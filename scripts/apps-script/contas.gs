/**
 * Central de contas do Home Care: leva as faturas do Gmail para a tela A Pagar.
 *
 * Roda na SUA conta Google (Apps Script), de hora em hora:
 *  1. pergunta ao app quais remetentes estão cadastrados nas contas fixas;
 *  2. procura e-mails NÃO processados desses remetentes nos últimos 45 dias;
 *  3. manda o texto do e-mail e os PDFs anexos para o app;
 *  4. marca o e-mail com o marcador "Home Care/Processado".
 *
 * Também pode ser chamado pelo botão "Buscar faturas" do app (doPost abaixo),
 * depois de publicado como app da web.
 *
 * Ele só lê. Não responde, não encaminha, não apaga e não paga nada.
 *
 * Como instalar: veja scripts/apps-script/LEIA-ME.md
 */

var MARCADOR = "Home Care/Processado";
var DIAS = 45;
var MAX_PDF_BYTES = 3 * 1024 * 1024;

function configuracao_() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty("APP_URL");
  var segredo = props.getProperty("CONTAS_WEBHOOK_SECRET");
  if (!url || !segredo) throw new Error("Configure APP_URL e CONTAS_WEBHOOK_SECRET em Configurações do projeto > Propriedades do script.");
  return { url: url.replace(/\/+$/, ""), segredo: segredo };
}

function chamar_(metodo, corpo) {
  var cfg = configuracao_();
  var opcoes = {
    method: metodo,
    muteHttpExceptions: true,
    headers: { "x-contas-secret": cfg.segredo },
  };
  if (corpo) {
    opcoes.contentType = "application/json";
    opcoes.payload = JSON.stringify(corpo);
  }
  var resp = UrlFetchApp.fetch(cfg.url + "/api/contas/entrada", opcoes);
  var texto = resp.getContentText();
  var json = {};
  try { json = JSON.parse(texto); } catch (e) { json = { bruto: texto }; }
  return { status: resp.getResponseCode(), json: json };
}

function enderecoDe_(from) {
  var m = String(from).match(/<([^>]+)>/);
  return (m ? m[1] : String(from)).trim().toLowerCase();
}

/** Função principal (é ela que o gatilho de hora em hora chama). Devolve um resumo do que fez. */
function buscarFaturas() {
  var resumo = { emails: 0, novas: 0, jaExistiam: 0, falhas: 0 };
  var r = chamar_("get");
  if (r.status !== 200) throw new Error("O app recusou a lista de remetentes: " + r.status + " " + JSON.stringify(r.json));
  var remetentes = r.json.remetentes || [];
  if (!remetentes.length) { console.log("Nenhum remetente cadastrado nas contas fixas."); return resumo; }

  var marcador = GmailApp.getUserLabelByName(MARCADOR) || GmailApp.createLabel(MARCADOR);
  var consulta = "(" + remetentes.map(function (e) { return "from:" + e; }).join(" OR ") + ")" +
    " newer_than:" + DIAS + "d -label:" + MARCADOR.replace(/ /g, "-").replace(/\//g, "-");
  var conversas = GmailApp.search(consulta, 0, 30);

  conversas.forEach(function (conversa) {
    var tudoOk = true;
    conversa.getMessages().forEach(function (msg) {
      var de = enderecoDe_(msg.getFrom());
      if (remetentes.indexOf(de) === -1) return; // só o remetente cadastrado

      var pdfs = msg.getAttachments({ includeInlineImages: false })
        .filter(function (a) { return /\.pdf$/i.test(a.getName()) && a.getSize() <= MAX_PDF_BYTES; })
        .slice(0, 3)
        .map(function (a) { return { nome: a.getName(), base64: Utilities.base64Encode(a.getBytes()) }; });

      var resp = chamar_("post", {
        messageId: msg.getId(),
        remetente: de,
        assunto: msg.getSubject(),
        recebidoEm: msg.getDate().toISOString(),
        corpo: msg.getPlainBody(),
        pdfs: pdfs,
      });
      console.log(de + " | " + msg.getSubject() + " -> " + resp.status + " " + JSON.stringify(resp.json));
      resumo.emails++;
      var st = resp.json && resp.json.status;
      if (st === "criada" || st === "preencheu_fixa") resumo.novas++;
      else if (st === "ja_existia") resumo.jaExistiam++;
      else if (resp.status >= 400) resumo.falhas++;
      // 5xx = falha do app: tenta de novo na próxima hora
      if (resp.status >= 500) tudoOk = false;
    });
    if (tudoOk) conversa.addLabel(marcador);
  });
  return resumo;
}

/**
 * Porta de entrada do botão "Buscar faturas" do app.
 * Só funciona depois de Implantar > Nova implantação > App da Web
 * (Executar como: eu; Quem pode acessar: qualquer pessoa).
 * O app manda {"segredo": CONTAS_WEBHOOK_SECRET} no corpo; sem o segredo certo, nada roda.
 */
function doPost(e) {
  var saida = function (obj) {
    return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
  };
  var corpo = {};
  try { corpo = JSON.parse((e && e.postData && e.postData.contents) || "{}"); } catch (err) { corpo = {}; }
  var segredo = PropertiesService.getScriptProperties().getProperty("CONTAS_WEBHOOK_SECRET");
  if (!segredo || corpo.segredo !== segredo) return saida({ ok: false, erro: "nao_autorizado" });

  // evita duas buscas ao mesmo tempo (botão + gatilho de hora em hora)
  var trava = LockService.getScriptLock();
  if (!trava.tryLock(5000)) return saida({ ok: false, erro: "ocupado" });
  try {
    return saida({ ok: true, resumo: buscarFaturas() });
  } catch (err) {
    console.error(err);
    return saida({ ok: false, erro: "falha", motivo: String(err && err.message || err) });
  } finally {
    trava.releaseLock();
  }
}

/** Rode UMA vez para criar o gatilho de hora em hora. */
function instalarGatilho() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "buscarFaturas") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("buscarFaturas").timeBased().everyHours(1).create();
  console.log("Gatilho criado: buscarFaturas de hora em hora.");
}

/**
 * Rode quando o app tiver mudado a leitura das faturas: tira o marcador
 * "Home Care/Processado" das conversas dos remetentes cadastrados (últimos DIAS dias)
 * e busca de novo. O app ignora o que já tinha entrado, então não duplica.
 */
function refazerUltimos() {
  var r = chamar_("get");
  if (r.status !== 200) throw new Error("O app recusou a lista de remetentes: " + r.status + " " + JSON.stringify(r.json));
  var remetentes = r.json.remetentes || [];
  var marcador = GmailApp.getUserLabelByName(MARCADOR);
  if (marcador && remetentes.length) {
    var consulta = "(" + remetentes.map(function (e) { return "from:" + e; }).join(" OR ") + ")" +
      " newer_than:" + DIAS + "d label:" + MARCADOR.replace(/ /g, "-").replace(/\//g, "-");
    GmailApp.search(consulta, 0, 30).forEach(function (c) { c.removeLabel(marcador); });
  }
  buscarFaturas();
}
