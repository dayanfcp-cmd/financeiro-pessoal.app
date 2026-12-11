"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";
import { createClient } from "@/lib/supabase/client";
import type { Activity, ActivityCompletion, ActivityOccurrenceOverride, Profile, ShoppingItem, Recorrencia, ActivityType, ActivityPeriod } from "@/lib/types/database";
import { PainelAtividades } from "@/components/app/PainelAtividades";

const ACCENT = "#12A87A";
type Aba = "hoje"|"semana"|"compras"|"painel";
const PERIODOS = [
  { id: "matutino", label: "MATUTINO", color: "#F4B400", bg: "#FFF8E8", border: "#F6D98B" },
  { id: "vespertino", label: "VESPERTINO", color: "#2878D8", bg: "#EEF5FF", border: "#C9DDF8" },
  { id: "noturno", label: "NOTURNO", color: "#7447D9", bg: "#F3EEFF", border: "#DCCEFF" },
] as const;
const periodoOrDefault = (a: Activity) => (a.periodo === "vespertino" || a.periodo === "noturno") ? a.periodo : "matutino";
const periodoInfo = (a: Activity) => PERIODOS.find(p => p.id === periodoOrDefault(a)) ?? PERIODOS[0];
const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const dataLocalISO = (d = new Date()) => {
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
};
const hojeISO = () => dataLocalISO();
const vence = (a: Activity, d: number) => a.recorrencia === "diario" || (a.dias_semana ?? []).includes(d);

export function AtividadesV2Client({ meuId, householdId, membros, atividadesIniciais, conclusoesHojeIniciais, comprasIniciais }: {
  meuId:string; householdId:string; membros:Profile[]; atividadesIniciais:Activity[]; conclusoesHojeIniciais:ActivityCompletion[]; comprasIniciais:ShoppingItem[];
}) {
  const router = useRouter();
  const [aba,setAba] = useState<Aba>("hoje");
  const [saindo,setSaindo] = useState(false);
  function trocarAba(a:Aba){ setAba(a); window.scrollTo({top:0}); }
  async function sair(){ if(saindo)return; setSaindo(true); await createClient().auth.signOut(); router.replace("/entrar"); router.refresh(); }
  const [atividades,setAtividades] = useState(atividadesIniciais);
  const [conclusoes,setConclusoes] = useState(conclusoesHojeIniciais);
  const [compras,setCompras] = useState(comprasIniciais);
  const [modal,setModal] = useState<"atividade"|"compra"|null>(null);
  const [editar,setEditar] = useState<Activity|null>(null);
  const [flex,setFlex] = useState<Activity|null>(null);
  const [salvando,setSalvando] = useState(false);
  const [adiantamentos,setAdiantamentos] = useState<ActivityOccurrenceOverride[]>([]);
  const supabase=createClient();
  const hoje=new Date(new Intl.DateTimeFormat("en-US",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format()).getDay();
  const hojeData=hojeISO();
  const movedFromToday=new Set(adiantamentos.filter(o=>o.original_date===hojeData).map(o=>o.activity_id));
  const movedToToday=new Set(adiantamentos.filter(o=>o.target_date===hojeData).map(o=>o.activity_id));
  const minhas=atividades.filter(a=>a.ativo&&a.responsavel===meuId&&((vence(a,hoje)&&!movedFromToday.has(a.id))||movedToToday.has(a.id)));
  const feitas=useMemo(()=>new Map(conclusoes.map(c=>[c.activity_id,c])),[conclusoes]);
  const minhasOrdenadas=[...minhas].sort((a,b)=>{const oa=PERIODOS.findIndex(p=>p.id===periodoOrDefault(a));const ob=PERIODOS.findIndex(p=>p.id===periodoOrDefault(b));return oa-ob||a.nome.localeCompare(b.nome,"pt-BR")});
  const pendentesCompra=compras.filter(i=>!i.comprado);
  const arquivadasCompra=compras.filter(i=>i.comprado);

  async function recarregar(){
    const [a,c,cp,o]=await Promise.all([
      supabase.from("activities").select("*").eq("household_id",householdId).eq("ativo",true).order("created_at"),
      supabase.from("activity_completions").select("*").eq("household_id",householdId).eq("data",hojeISO()),
      supabase.from("shopping_items").select("*").eq("household_id",householdId).order("created_at"),
      supabase.from("activity_occurrence_overrides").select("*").eq("household_id",householdId)
    ]);
    if(a.data)setAtividades(a.data as Activity[]);
    if(c.data)setConclusoes(c.data as ActivityCompletion[]);
    if(cp.data)setCompras(cp.data as ShoppingItem[]);
    if(o.data)setAdiantamentos(o.data as ActivityOccurrenceOverride[]);
  }

  useEffect(()=>{ recarregar(); },[]);

  function dataSemana(d:number){const x=new Date();x.setHours(12,0,0,0);x.setDate(x.getDate()-x.getDay()+d);return dataLocalISO(x);}
  async function adiantarTarefa(a:Activity, originalDay:number, targetDay:number){
    if(a.recorrencia==="diario"){alert("Tarefas diárias não podem ser adiantadas.");return;}
    if(originalDay===targetDay)return;
    const original_date=dataSemana(originalDay), target_date=dataSemana(targetDay);
    const {error}=await supabase.from("activity_occurrence_overrides").upsert({activity_id:a.id,household_id:householdId,original_date,target_date,created_by:meuId},{onConflict:"activity_id,original_date"});
    if(error){alert(`Não foi possível adiantar a tarefa: ${error.message}`);return;}
    await recarregar();
  }

  async function concluirNormal(a:Activity){
    const existente=feitas.get(a.id);
    if(existente) await supabase.from("activity_completions").delete().eq("id",existente.id);
    else await supabase.from("activity_completions").upsert({activity_id:a.id,household_id:householdId,data:hojeISO(),feito_por:meuId,validacao_resultado:null,verificado_em:null},{onConflict:"activity_id,data"});
    await recarregar();
  }
  async function registrarFlex(resultado:boolean){
    if(!flex)return; setSalvando(true);
    const {error}=await supabase.from("activity_completions").upsert({activity_id:flex.id,household_id:householdId,data:hojeISO(),feito_por:meuId,validacao_resultado:resultado,verificado_em:new Date().toISOString()},{onConflict:"activity_id,data"});
    setSalvando(false); if(error){alert("Não foi possível registrar a verificação.");return;} setFlex(null); await recarregar();
  }
  async function arquivarCompra(i:ShoppingItem){setCompras(p=>p.map(x=>x.id===i.id?{...x,comprado:true}:x));const {error}=await supabase.from("shopping_items").update({comprado:true}).eq("id",i.id);if(error)await recarregar();}
  async function desarquivarCompra(i:ShoppingItem){await supabase.from("shopping_items").update({comprado:false}).eq("id",i.id);await recarregar();}
  async function excluirCompra(id:string){await supabase.from("shopping_items").delete().eq("id",id);await recarregar();}
  async function excluirAtividade(id:string){if(!confirm("Excluir esta tarefa? Ela sairá da programação, mas o histórico será preservado."))return;await supabase.from("activities").update({ativo:false}).eq("id",id);await recarregar();}

  const ABAS:{id:Aba;label:string;icon:string;titulo:string}[]=[
    {id:"hoje",label:"Hoje",icon:"check",titulo:"Hoje"},
    {id:"semana",label:"Semana",icon:"calendario",titulo:"Semana"},
    {id:"compras",label:"Compras",icon:"carrinho",titulo:"Lista de compras"},
    {id:"painel",label:"Painel",icon:"painel",titulo:"Painel"},
  ];
  const tituloAba=ABAS.find(x=>x.id===aba)?.titulo??"";
  const novo=()=>setModal(aba==="compras"?"compra":"atividade");

  return <div className="w-full md:flex md:max-w-[1180px] md:mx-auto md:min-h-[100dvh] md:shadow-[0_0_44px_rgba(76,60,150,0.10)]">
    {/* menu lateral - computador */}
    <aside className="hidden md:flex md:flex-col md:w-[240px] md:flex-none bg-white border-r border-[#E9E7F5] px-4 py-6 gap-1 sticky top-0 h-[100dvh]">
      <div className="flex items-center gap-2.5 px-2 pb-5 font-extrabold text-[15.5px] tracking-tight">
        <span className="w-[30px] h-[30px] rounded-[9px] grid place-items-center text-white" style={{background:"linear-gradient(150deg,#3FCB9C 0%,#12A87A 55%,#0B7A57 100%)"}}><Icon name="check" className="w-[17px] h-[17px]"/></span>
        Atividades
      </div>
      {ABAS.map(t=><button key={t.id} onClick={()=>trocarAba(t.id)} className={`flex items-center gap-3 rounded-xl px-3 py-3 text-[14.5px] font-semibold text-left transition ${aba===t.id?"bg-[#E8FAF4] text-[#087A58]":"text-[#6E7091] hover:bg-[#F3F2F8] hover:text-[#20233D]"}`}><Icon name={t.icon} className="w-5 h-5"/>{t.label}</button>)}
      <button onClick={novo} className="mt-3.5 rounded-[13px] text-white font-extrabold py-3 flex items-center justify-center gap-2 shadow-lg shadow-[#12A87A]/30 active:scale-[0.98] transition" style={{background:ACCENT}}><Icon name="plus" className="w-5 h-5"/>{aba==="compras"?"Novo item":"Nova tarefa"}</button>
      <div className="mt-auto pt-4 border-t border-[#E9E7F5] flex flex-col gap-1">
        <button onClick={()=>router.push("/")} className="flex items-center gap-3 rounded-xl px-3 py-3 text-[13.5px] font-semibold text-[#6E7091] hover:bg-[#F3F2F8] w-full"><Icon name="inicio" className="w-[18px] h-[18px]"/>Módulos</button>
        <button onClick={sair} disabled={saindo} className="flex items-center gap-3 rounded-xl px-3 py-3 text-[13.5px] font-semibold text-[#6E7091] hover:bg-[#F3F2F8] w-full disabled:opacity-60"><Icon name="sair" className="w-[18px] h-[18px]"/>{saindo?"Saindo...":"Sair"}</button>
      </div>
    </aside>

    <div className="flex-1 min-w-0 flex flex-col min-h-[100dvh] pb-28 md:pb-16">
      <header className="sticky top-0 z-20 bg-[var(--bg,#F5F4FB)] px-5 pt-[calc(env(safe-area-inset-top)+14px)] pb-3 md:px-8 md:pt-6 flex items-center gap-3">
        <button onClick={()=>router.push("/")} aria-label="Voltar aos módulos" className="md:hidden w-9 h-9 rounded-full bg-white border border-[#E9E7F5] grid place-items-center flex-none"><Icon name="chev" className="w-4 h-4 rotate-180 text-[#6E7091]"/></button>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] tracking-[0.14em] uppercase text-[#6E7091] font-bold">Atividades da casa</div>
          <h1 className="text-[21px] md:text-[26px] font-extrabold tracking-tight truncate">{tituloAba}</h1>
        </div>
        <button onClick={sair} disabled={saindo} className="md:hidden flex-none px-3.5 py-2 rounded-xl bg-white border border-[#E9E7F5] text-[11.5px] font-extrabold text-[#6E7091] active:scale-95 disabled:opacity-60">{saindo?"Saindo...":"Sair"}</button>
      </header>
      <main className="flex-1 min-w-0 px-4 md:px-8">
        <div key={aba} className="w-full min-w-0 md:max-w-[720px] fade-in">
      {aba==="hoje"&&<>
        <SectionTitle text="Suas tarefas de hoje" meta={`${minhas.filter(a=>a.tipo==="flex"?feitas.get(a.id)?.validacao_resultado===true:!!feitas.get(a.id)).length}/${minhas.length}`}/>
        <div className="bg-white rounded-[20px] shadow-[0_2px_4px_rgba(76,60,150,.05),0_14px_34px_rgba(76,60,150,.09)] px-4">
          {minhas.length===0?<Empty text="Nada atribuído a você hoje"/>:minhasOrdenadas.map(a=>{const c=feitas.get(a.id);const realizado=a.tipo==="flex"?c?.validacao_resultado===true:!!c;const per=periodoInfo(a);return <div key={a.id} className="py-3 border-b border-[#E9E7F5] last:border-0 flex items-center gap-3">
            {a.tipo==="flex"
              ?<button onClick={()=>setFlex(a)} aria-label={realizado?"Verificação concluída":"Verificar condição"} className={`w-7 h-7 rounded-xl border-2 grid place-items-center flex-none active:scale-95 transition ${realizado?"border-[#12A87A] bg-[#E8FAF4]":"border-[#F0B429] bg-[#FFF8E8]"}`}>{realizado?<Icon name="check" className="w-3.5 h-3.5 text-[#12A87A]"/>:<span className="text-[11px] font-black text-[#B57900]">?</span>}</button>
              :<button onClick={()=>concluirNormal(a)} aria-label={realizado?"Desmarcar":"Marcar como feita"} className={`w-7 h-7 rounded-xl border-2 grid place-items-center flex-none active:scale-95 transition ${realizado?"bg-[#12A87A] border-[#12A87A]":"bg-white border-[#DAD8E6] hover:border-[#12A87A]"}`}>{realizado&&<Icon name="check" className="w-3.5 h-3.5 text-white"/>}</button>}
            <button onClick={()=>a.tipo==="flex"?setFlex(a):concluirNormal(a)} className="flex-1 min-w-0 text-left">
              <div className="flex items-center gap-2 min-w-0"><span className={`text-[14.5px] font-semibold truncate ${realizado?"line-through text-[#6E7091]":""}`}>{a.nome}</span><PeriodoTag p={per}/></div>
              <div className="text-[11.5px] text-[#6E7091] mt-0.5 truncate">{a.tipo==="flex"?(c?(c.validacao_resultado?"Verificação: condição verdadeira · contabilizada":"Verificação: condição falsa · não contabilizada"):"Verificação pendente"):(a.recorrencia==="diario"?"Todo dia":"Programada")}</div>
            </button>
            <button aria-label={`Editar ${a.nome}`} onClick={()=>setEditar(a)} className="w-8 h-8 rounded-full grid place-items-center text-[#6E7091] hover:bg-[#F3F2F8] active:scale-90 transition flex-none"><Icon name="editar" className="w-4 h-4"/></button>
            <button aria-label={`Excluir ${a.nome}`} onClick={()=>excluirAtividade(a.id)} className="w-8 h-8 rounded-full grid place-items-center text-[#F0616D] hover:bg-[#FDECEE] active:scale-90 transition flex-none"><Icon name="lixeira" className="w-4 h-4"/></button>
          </div>})}
        </div>
        <SectionTitle text="Lista de compras" meta={`${pendentesCompra.length} pendente${pendentesCompra.length===1?"":"s"}`} className="mt-7"/>
        <div className="bg-white rounded-[20px] shadow-[0_2px_4px_rgba(76,60,150,.05),0_14px_34px_rgba(76,60,150,.09)] px-4">{pendentesCompra.length?pendentesCompra.map(i=><ShoppingRow key={i.id} item={i} onArchive={()=>arquivarCompra(i)} onDelete={()=>excluirCompra(i.id)}/>):<Empty text="Nenhum item pendente"/>}</div>
      </>}
      {aba==="semana"&&<Semana atividades={atividades} membros={membros} adiantamentos={adiantamentos} householdId={householdId} onEdit={setEditar} onAdvance={adiantarTarefa}/>} 
      {aba==="compras"&&<><div className="flex items-center justify-between mb-2"><SectionTitle text="Itens para comprar" meta={`${pendentesCompra.length}`}/><button onClick={()=>setModal("compra")} className="text-[12px] font-extrabold text-[#12A87A]">+ Adicionar</button></div><div className="bg-white rounded-[20px] px-4 shadow-[0_2px_4px_rgba(76,60,150,.05),0_14px_34px_rgba(76,60,150,.09)]">{pendentesCompra.length?pendentesCompra.map(i=><ShoppingRow key={i.id} item={i} onArchive={()=>arquivarCompra(i)} onDelete={()=>excluirCompra(i.id)}/>):<Empty text="Sua lista está vazia"/>}</div><div className="mt-7 text-[13px] font-bold text-[#6E7091] mb-2">Arquivados</div><div className="bg-white rounded-[20px] px-4 shadow-sm">{arquivadasCompra.length?arquivadasCompra.map(i=><div key={i.id} className="flex items-center gap-3 py-3 border-b border-[#E9E7F5] last:border-0"><div className="flex-1 min-w-0"><div className="text-[14px] font-semibold line-through text-[#6E7091] truncate">{i.nome}</div><div className="text-[11px] text-[#9A9BB0]">Comprado / arquivado</div></div><button onClick={()=>desarquivarCompra(i)} className="text-[11px] font-bold text-[#6E7091]">Reabrir</button></div>):<Empty text="Nenhum item arquivado"/>}</div></>}
      {aba==="painel"&&<PainelAtividades meuId={meuId} householdId={householdId} membros={membros}/>}
        </div>
      </main>
    </div>

    {/* barra inferior - celular */}
    <nav className="md:hidden fixed left-0 right-0 bottom-0 z-30 h-[calc(64px+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] bg-white/95 backdrop-blur border-t border-[#E9E7F5] flex max-w-[460px] mx-auto">
      <Tab icon="check" label="Hoje" active={aba==="hoje"} onClick={()=>trocarAba("hoje")}/>
      <Tab icon="calendario" label="Semana" active={aba==="semana"} onClick={()=>trocarAba("semana")}/>
      <div className="flex-1 grid place-items-center"><button aria-label={aba==="compras"?"Novo item":"Nova tarefa"} onClick={novo} className="relative -top-3.5 w-14 h-14 rounded-full text-white grid place-items-center shadow-lg shadow-[#12A87A]/40 active:scale-95 transition" style={{background:ACCENT}}><Icon name="plus" className="w-6 h-6"/></button></div>
      <Tab icon="carrinho" label="Compras" active={aba==="compras"} onClick={()=>trocarAba("compras")}/>
      <Tab icon="painel" label="Painel" active={aba==="painel"} onClick={()=>trocarAba("painel")}/>
    </nav>
    {modal==="atividade"&&<NovaAtividade membros={membros} onClose={()=>setModal(null)} onSaved={recarregar}/>} 
    {modal==="compra"&&<NovaCompra membros={membros} meuId={meuId} onClose={()=>setModal(null)} onSaved={recarregar}/>} 
    {editar&&<EditarAtividade atividade={editar} membros={membros} onClose={()=>setEditar(null)} onSaved={async()=>{setEditar(null);await recarregar();}}/>}
    {flex&&<FlexModal activity={flex} completion={feitas.get(flex.id)} busy={salvando} onClose={()=>setFlex(null)} onResult={registrarFlex}/>} 
  </div>;
}

function PeriodoTag({p}:{p:{label:string;color:string;bg:string;border:string}}){return <span style={{color:p.color,background:p.bg,borderColor:p.border}} className="flex-none px-1.5 py-0.5 rounded-md border text-[8.5px] font-black tracking-wide">{p.label.slice(0,3)}</span>}
function SectionTitle({text,meta,className=""}:{text:string;meta?:string;className?:string}){return <div className={`flex items-baseline justify-between mb-2 px-1 ${className}`}><span className="text-[13px] font-bold text-[#6E7091]">{text}</span>{meta&&<span className="text-[12px] text-[#6E7091]">{meta}</span>}</div>}
function Empty({text}:{text:string}){return <div className="text-center text-[13px] text-[#6E7091] py-10">{text}</div>}
function Metric({label,value}:{label:string;value:string}){return <div className="bg-white rounded-[18px] p-4 shadow-sm"><div className="text-[26px] font-black tracking-tight">{value}</div><div className="text-[11px] text-[#6E7091] mt-1">{label}</div></div>}
function Tab({icon,label,active,onClick}:{icon:string;label:string;active:boolean;onClick:()=>void}){return <button onClick={onClick} className="flex-1 flex flex-col items-center justify-center gap-1 pt-1" style={{color:active?ACCENT:"#6E7091"}}><Icon name={icon} className="w-5 h-5"/><span className="text-[10px] font-bold">{label}</span></button>}
function ShoppingRow({item,onArchive,onDelete}:{item:ShoppingItem;onArchive:()=>void;onDelete:()=>void}){return <div className="flex items-center gap-3 py-3 border-b border-[#E9E7F5] last:border-0"><button onClick={onArchive} className="w-6 h-6 rounded-lg border-2 border-[#E9E7F5] bg-white grid place-items-center flex-none hover:border-[#12A87A] active:scale-95 transition" aria-label="Arquivar como comprado"></button><div className="flex-1 min-w-0"><div className="text-[14.5px] font-semibold truncate">{item.nome}</div><div className="text-[11px] text-[#6E7091]">{item.responsavel?"Responsável definido":"Lista da casa"}</div></div><button onClick={onDelete} className="text-[11px] text-[#F0616D] font-semibold">Excluir</button></div>}

function Semana({atividades,membros,adiantamentos,householdId,onEdit,onAdvance}:{atividades:Activity[];membros:Profile[];adiantamentos:ActivityOccurrenceOverride[];householdId:string;onEdit:(a:Activity)=>void;onAdvance:(a:Activity,o:number,t:number)=>void}){
  const supabase=createClient();
  const [dia,setDia]=useState(()=>new Date(`${dataLocalISO()}T12:00:00`).getDay());
  const [conclusoes,setConclusoes]=useState<ActivityCompletion[]>([]);
  const [movendo,setMovendo]=useState<string|null>(null);
  const inicioISO=useMemo(()=>dataDia(0),[]);
  const fimISO=useMemo(()=>dataDia(6),[]);
  useEffect(()=>{let ativo=true;(async()=>{const {data}=await supabase.from("activity_completions").select("*").eq("household_id",householdId).gte("data",inicioISO).lte("data",fimISO);if(ativo)setConclusoes((data??[]) as ActivityCompletion[])})();return()=>{ativo=false}},[householdId,inicioISO,fimISO]);
  const dataSelecionada=dataDia(dia);
  const movedIn=adiantamentos.filter(o=>o.target_date===dataSelecionada).map(o=>o.activity_id);
  const movedOut=adiantamentos.filter(o=>o.original_date===dataSelecionada).map(o=>o.activity_id);
  const lista=atividades.filter(a=>a.ativo&&((vence(a,dia)&&!movedOut.includes(a.id))||movedIn.includes(a.id)));
  const realizado=(a:Activity)=>{const c=conclusoes.find(x=>x.activity_id===a.id&&x.data===dataSelecionada);return a.tipo==="flex"?c?.validacao_resultado===true:!!c};
  const totalRealizadas=lista.filter(realizado).length;
  return <><div className="grid grid-cols-7 gap-1.5 mb-4">{DIAS.map((d,i)=>{const data=dataDia(i);const total=atividades.filter(a=>a.ativo&&((vence(a,i)&&!adiantamentos.some(o=>o.original_date===data&&o.activity_id===a.id))||adiantamentos.some(o=>o.target_date===data&&o.activity_id===a.id))).length;const concl=conclusoes.filter(c=>c.data===data).filter(c=>{const a=atividades.find(x=>x.id===c.activity_id);return a?.tipo==="flex"?c.validacao_resultado===true:!!a}).length;return <button key={d} onClick={()=>setDia(i)} className="rounded-xl py-2 bg-white shadow-sm active:scale-95 transition" style={{border:dia===i?`2px solid ${ACCENT}`:"2px solid transparent"}}><div className="text-[9.5px] font-bold text-[#6E7091]">{d}</div><div className="text-[9px] font-black text-[#20202D] mt-0.5">{concl}/{total}</div></button>})}</div><div className="flex items-center justify-between mb-2 px-1"><div className="text-[13px] font-bold text-[#6E7091]">{DIAS[dia]} · {dataSelecionada}</div><div className="text-[12px] font-extrabold text-[#12A87A]">{totalRealizadas}/{lista.length}</div></div><div className="space-y-3">{membros.map((p,idx)=>{const itens=lista.filter(a=>a.responsavel===p.id);if(!itens.length)return null;const cor=idx%2===0?"bg-[#EEF8F4] border-[#CDEDE2]":"bg-[#F2EEFF] border-[#DDD3FF]";return <div key={p.id} className={`rounded-[20px] p-4 shadow-sm border ${cor}`}><div className="flex items-center gap-2 mb-2"><div className="w-8 h-8 rounded-full overflow-hidden bg-white grid place-items-center text-[11px] font-black text-[#6C4BF4]">{p.avatar_url?<img src={p.avatar_url} alt={p.nome} className="w-full h-full object-cover"/>:p.nome.charAt(0).toUpperCase()}</div><div className="text-[13px] font-extrabold text-[#20202D]">{p.nome}</div><div className="ml-auto text-[11px] font-black text-[#6E7091]">{itens.filter(realizado).length}/{itens.length}</div></div>{PERIODOS.map(periodo=>{const grupo=itens.filter(a=>periodoOrDefault(a)===periodo.id);if(!grupo.length)return null;return <div key={periodo.id} className="mt-3"><div style={{color:periodo.color,background:periodo.bg,borderColor:periodo.border}} className="flex items-center gap-2 px-3 py-2 rounded-xl border text-[10px] font-black tracking-wide"><span className="w-2 h-2 rounded-full" style={{background:periodo.color}}/>{periodo.label}</div>{grupo.map(a=>{const ok=realizado(a);return <div key={`${a.id}|${dataSelecionada}`} className="relative py-3 border-t border-black/5 flex items-center gap-2.5"><div className={`w-7 h-7 rounded-xl border-2 grid place-items-center flex-none ${ok?"bg-[#12A87A] border-[#12A87A]":"bg-white border-[#E2E0EA]"}`}>{ok&&<Icon name="check" className="w-3.5 h-3.5 text-white"/>}</div><div className="flex-1 min-w-0"><div className={`text-[14px] font-semibold truncate ${ok?"line-through text-[#6E7091]":"text-[#20202D]"}`}>{a.nome}</div><div className="text-[10px] text-[#6E7091]">{a.tipo==="flex"?"Flex · validação":"Tarefa"}{movedIn.includes(a.id)?" · adiantada para hoje":""}</div></div><button aria-label={`Editar ${a.nome}`} onClick={()=>onEdit(a)} className="w-9 h-9 rounded-full grid place-items-center text-[#6E7091] hover:bg-white/70 active:scale-90 transition flex-none"><Icon name="editar" className="w-4 h-4"/></button>{a.recorrencia!=="diario"&&<button onClick={()=>setMovendo(movendo===a.id?null:a.id)} className="flex-none px-2.5 py-2 rounded-xl bg-white/70 text-[10.5px] font-extrabold text-[#6E7091] active:scale-95">Adiantar</button>}{movendo===a.id&&<select autoFocus defaultValue={dia} onChange={e=>{onAdvance(a,dia,Number(e.target.value));setMovendo(null)}} className="absolute right-0 top-full -mt-1 z-20 rounded-xl border border-[#E9E7F5] bg-white px-2 py-2 text-[11px] shadow-lg">{DIAS.map((d,i)=><option key={d} value={i}>{d}</option>)}</select>}</div>})}</div>})}</div>})}</div>{!lista.length&&<Empty text="Nada programado nesse dia"/>}</>
}
function dataDia(d:number){const agora=new Date();const partes=new Intl.DateTimeFormat("en-US",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(agora);const get=(t:string)=>partes.find(p=>p.type===t)?.value??"";const x=new Date(Number(get("year")),Number(get("month"))-1,Number(get("day")),12,0,0,0);x.setDate(x.getDate()-x.getDay()+d);return dataLocalISO(x)}
function Overlay({children}:{children:React.ReactNode}){return <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] grid place-items-center p-4">{children}</div>}
function VoiceButton({onText}:{onText:(text:string)=>void}){const [ouvindo,setOuvindo]=useState(false);function start(){const W=window as unknown as {SpeechRecognition?:new()=>any;webkitSpeechRecognition?:new()=>any};const C=W.SpeechRecognition||W.webkitSpeechRecognition;if(!C){alert("Seu navegador não oferece ditado por voz.");return;}const r=new C();r.lang="pt-BR";r.interimResults=false;r.continuous=false;r.onstart=()=>setOuvindo(true);r.onend=()=>setOuvindo(false);r.onerror=()=>setOuvindo(false);r.onresult=(e:any)=>onText(e.results[0][0].transcript);r.start();}return <button type="button" aria-label="Ditar tarefa" onClick={start} className={`w-11 h-11 rounded-2xl grid place-items-center border ${ouvindo?"bg-[#FFF8E8] border-[#F0B429] text-[#B57900]":"bg-[#F7F6FC] border-[#E9E7F5] text-[#6E7091]"} active:scale-95 transition`}><Icon name="microfone" className="w-5 h-5"/></button>}

function EditarAtividade({atividade,membros,onClose,onSaved}:{atividade:Activity;membros:Profile[];onClose:()=>void;onSaved:()=>void}){const [nome,setNome]=useState(atividade.nome);const [resp,setResp]=useState(atividade.responsavel||membros[0]?.id||"");const [tipo,setTipo]=useState<ActivityType>(atividade.tipo);const [cond,setCond]=useState(atividade.condicao||"");const [rec,setRec]=useState<Recorrencia>(atividade.recorrencia);const [dias,setDias]=useState<number[]>(atividade.dias_semana||[]);const [periodo,setPeriodo]=useState<ActivityPeriod>(atividade.periodo||"matutino");const [busy,setBusy]=useState(false);const supabase=createClient();function toggleDia(d:number){setDias(p=>p.includes(d)?p.filter(x=>x!==d):[...p,d].sort((a,b)=>a-b));}async function save(){if(!nome.trim()||!resp)return;if(rec!=="diario"&&!dias.length){alert("Escolha pelo menos um dia da semana.");return;}if(tipo==="flex"&&!cond.trim()){alert("Informe a condição da tarefa Flex.");return;}setBusy(true);const {error}=await supabase.from("activities").update({nome:nome.trim(),responsavel:resp,tipo,condicao:tipo==="flex"?cond.trim():null,recorrencia:rec,dias_semana:rec==="diario"?null:dias,periodo}).eq("id",atividade.id);setBusy(false);if(error){alert(`Não foi possível salvar a tarefa: ${error.message}`);return;}onSaved();}return <Overlay><div className="bg-white rounded-[26px] w-[min(94vw,500px)] max-h-[90vh] overflow-y-auto p-5 shadow-2xl"><div className="flex items-center justify-between"><div><div className="text-[19px] font-extrabold">Editar tarefa</div><div className="text-[12px] text-[#6E7091] mt-1">Altere a programação sem criar outra tarefa.</div></div><button onClick={onClose} className="w-9 h-9 rounded-full bg-[#F3F2F8] text-[#6E7091]">×</button></div><label className="block text-[12px] font-bold text-[#6E7091] mt-5">Tarefa</label><div className="flex gap-2 mt-2"><input autoFocus value={nome} onChange={e=>setNome(e.target.value)} className="flex-1 rounded-2xl border border-[#E9E7F5] px-4 py-3 outline-none focus:ring-2 focus:ring-[#12A87A]"/><VoiceButton onText={t=>setNome(p=>p?`${p} ${t}`:t)}/></div><label className="block text-[12px] font-bold text-[#6E7091] mt-4">Responsável</label><select value={resp} onChange={e=>setResp(e.target.value)} className="w-full mt-2 rounded-2xl border border-[#E9E7F5] px-4 py-3 bg-white">{membros.map(m=><option key={m.id} value={m.id}>{m.nome}</option>)}</select><label className="block text-[12px] font-bold text-[#6E7091] mt-4">Tipo</label><div className="grid grid-cols-2 gap-2 mt-2"><button type="button" onClick={()=>setTipo("normal")} className={`rounded-2xl py-3 text-[12px] font-extrabold ${tipo==="normal"?"bg-[#E8FAF4] text-[#087A58]":"bg-[#F3F2F8] text-[#6E7091]"}`}>Tarefa normal</button><button type="button" onClick={()=>setTipo("flex")} className={`rounded-2xl py-3 text-[12px] font-extrabold ${tipo==="flex"?"bg-[#FFF8E8] text-[#B57900]":"bg-[#F3F2F8] text-[#6E7091]"}`}>Flex · validação</button></div>{tipo==="flex"&&<><label className="block text-[12px] font-bold text-[#6E7091] mt-4">Condição da validação</label><textarea value={cond} onChange={e=>setCond(e.target.value)} className="w-full mt-2 min-h-[88px] rounded-2xl border border-[#E9E7F5] px-4 py-3 outline-none focus:ring-2 focus:ring-[#F0B429]" placeholder="Ex.: Há roupa na máquina?"/></>}<label className="block text-[12px] font-bold text-[#6E7091] mt-4">Período</label><div className="grid grid-cols-3 gap-2 mt-2">{PERIODOS.map(p=><button type="button" key={p.id} onClick={()=>setPeriodo(p.id as ActivityPeriod)} style={{borderColor:periodo===p.id?p.color:"#E9E7F5",background:periodo===p.id?p.bg:"white",color:periodo===p.id?p.color:"#6E7091"}} className="rounded-2xl py-3 text-[10px] font-black">{p.label}</button>)}</div><label className="block text-[12px] font-bold text-[#6E7091] mt-4">Quando acontece</label><select value={rec} onChange={e=>setRec(e.target.value as Recorrencia)} className="w-full mt-2 rounded-2xl border border-[#E9E7F5] px-4 py-3 bg-white"><option value="diario">Todos os dias</option><option value="semanal">Dias selecionados</option><option value="personalizado">Programação personalizada</option></select>{rec!=="diario"&&<div className="grid grid-cols-7 gap-1.5 mt-3">{DIAS.map((d,i)=><button type="button" key={d} onClick={()=>toggleDia(i)} className={`rounded-xl py-2 text-[10px] font-bold border ${dias.includes(i)?"bg-[#E8FAF4] border-[#12A87A] text-[#087A58]":"bg-white border-[#E9E7F5] text-[#6E7091]"}`}>{d}</button>)}</div>}<div className="flex gap-2 mt-6"><button onClick={onClose} className="flex-1 py-3 rounded-2xl font-bold bg-[#F3F2F8]">Cancelar</button><button disabled={busy||!nome.trim()||!resp} onClick={save} className="flex-1 py-3 rounded-2xl font-bold text-white bg-[#12A87A] disabled:opacity-50">{busy?"Salvando…":"Salvar alterações"}</button></div></div></Overlay>}

function NovaAtividade({membros,onClose,onSaved}:{membros:Profile[];onClose:()=>void;onSaved:()=>void}){const [nome,setNome]=useState("");const [resp,setResp]=useState(membros[0]?.id||"");const [tipo,setTipo]=useState<ActivityType>("normal");const [cond,setCond]=useState("");const [rec,setRec]=useState<Recorrencia>("diario");const [dias,setDias]=useState<number[]>([]);const [periodo,setPeriodo]=useState<ActivityPeriod>("matutino");const [busy,setBusy]=useState(false);const supabase=createClient();function toggleDia(d:number){setDias(p=>p.includes(d)?p.filter(x=>x!==d):[...p,d].sort((a,b)=>a-b));}async function save(){if(!nome.trim()||!resp)return;if(rec!=="diario"&&!dias.length){alert("Escolha pelo menos um dia da semana.");return;}if(tipo==="flex"&&!cond.trim()){alert("Informe a condição da tarefa Flex.");return;}setBusy(true);const {error}=await supabase.from("activities").insert({nome:nome.trim(),responsavel:resp,tipo,condicao:tipo==="flex"?(cond.trim()||null):null,recorrencia:rec,dias_semana:rec==="diario"?null:dias,periodo,ativo:true});setBusy(false);if(error){alert(`Não foi possível criar a tarefa: ${error.message}`);return;}onClose();onSaved();}return <Overlay><div className="bg-white rounded-[24px] p-5 w-[min(92vw,440px)] max-h-[90vh] overflow-y-auto"><div className="text-[18px] font-extrabold">Nova tarefa</div><div className="flex gap-2 mt-4"><input autoFocus value={nome} onChange={e=>setNome(e.target.value)} placeholder="O que precisa ser feito?" className="flex-1 rounded-2xl border border-[#E9E7F5] px-4 py-3 outline-none focus:ring-2 focus:ring-[#12A87A]"/><VoiceButton onText={t=>setNome(p=>p?`${p} ${t}`:t)}/></div><label className="block text-[12px] font-bold text-[#6E7091] mt-4">Responsável</label><select value={resp} onChange={e=>setResp(e.target.value)} className="w-full mt-2 rounded-2xl border border-[#E9E7F5] px-4 py-3 bg-white">{membros.map(m=><option key={m.id} value={m.id}>{m.nome}</option>)}</select><div className="grid grid-cols-2 gap-2 mt-3"><button type="button" onClick={()=>setTipo("normal")} className={`rounded-2xl py-3 text-[12px] font-extrabold ${tipo==="normal"?"bg-[#E8FAF4] text-[#087A58]":"bg-[#F3F2F8] text-[#6E7091]"}`}>Tarefa normal</button><button type="button" onClick={()=>setTipo("flex")} className={`rounded-2xl py-3 text-[12px] font-extrabold ${tipo==="flex"?"bg-[#FFF8E8] text-[#B57900]":"bg-[#F3F2F8] text-[#6E7091]"}`}>Flex · validação</button></div>{tipo==="flex"&&<textarea value={cond} onChange={e=>setCond(e.target.value)} placeholder="Qual condição deve ser verificada?" className="w-full mt-3 min-h-[90px] rounded-2xl border border-[#E9E7F5] px-4 py-3"/>}<div className="mt-4"><div className="text-[12px] font-bold text-[#6E7091] mb-2">Período</div><div className="grid grid-cols-3 gap-2">{PERIODOS.map(p=><button type="button" key={p.id} onClick={()=>setPeriodo(p.id as ActivityPeriod)} style={{borderColor:periodo===p.id?p.color:"#E9E7F5",background:periodo===p.id?p.bg:"white",color:periodo===p.id?p.color:"#6E7091"}} className="rounded-2xl py-3 text-[10px] font-black border">{p.label}</button>)}</div></div><div className="mt-4"><div className="text-[12px] font-bold text-[#6E7091] mb-2">Programação</div><select value={rec} onChange={e=>{setRec(e.target.value as Recorrencia);if(e.target.value==="diario")setDias([])}} className="w-full rounded-2xl border border-[#E9E7F5] px-4 py-3 bg-white"><option value="diario">Todos os dias</option><option value="semanal">Dias selecionados</option><option value="personalizado">Programação personalizada</option></select>{rec!=="diario"&&<><div className="text-[11px] text-[#6E7091] mt-2">Selecione os dias em que essa tarefa deve aparecer.</div><div className="grid grid-cols-7 gap-1.5 mt-2">{DIAS.map((d,i)=><button type="button" key={d} onClick={()=>toggleDia(i)} className={`rounded-xl py-2 text-[10px] font-bold border ${dias.includes(i)?"bg-[#E8FAF4] border-[#12A87A] text-[#087A58]":"bg-white border-[#E9E7F5] text-[#6E7091]"}`}>{d}</button>)}</div></>}</div><div className="flex gap-2 mt-5"><button onClick={onClose} className="flex-1 py-3 rounded-2xl font-bold bg-[#F3F2F8]">Cancelar</button><button disabled={busy||!nome.trim()||!resp||(tipo==="flex"&&!cond.trim())||(rec!=="diario"&&!dias.length)} onClick={save} className="flex-1 py-3 rounded-2xl font-bold text-white bg-[#12A87A] disabled:opacity-50">{busy?"Criando…":"Criar tarefa"}</button></div></div></Overlay>}

function NovaCompra({membros,meuId,onClose,onSaved}:{membros:Profile[];meuId:string;onClose:()=>void;onSaved:()=>void}){const [nome,setNome]=useState("");const [resp,setResp]=useState(meuId);const [busy,setBusy]=useState(false);const supabase=createClient();async function save(){if(!nome.trim())return;setBusy(true);const {error}=await supabase.from("shopping_items").insert({nome:nome.trim(),responsavel:resp||null,comprado:false});setBusy(false);if(error){alert("Não foi possível adicionar o item.");return;}onClose();onSaved();}return <Overlay><div className="bg-white rounded-[24px] p-5 w-[min(92vw,420px)]"><div className="text-[18px] font-extrabold">Novo item de compra</div><input autoFocus value={nome} onChange={e=>setNome(e.target.value)} placeholder="Ex.: arroz, fralda, detergente" className="w-full mt-4 rounded-2xl border border-[#E9E7F5] px-4 py-3 outline-none focus:ring-2 focus:ring-[#12A87A]"/><select value={resp} onChange={e=>setResp(e.target.value)} className="w-full mt-3 rounded-2xl border border-[#E9E7F5] px-4 py-3 bg-white">{membros.map(m=><option key={m.id} value={m.id}>{m.nome}</option>)}</select><div className="flex gap-2 mt-4"><button onClick={onClose} className="flex-1 py-3 rounded-2xl font-bold bg-[#F3F2F8]">Cancelar</button><button disabled={busy||!nome.trim()} onClick={save} className="flex-1 py-3 rounded-2xl font-bold text-white bg-[#12A87A] disabled:opacity-50">Adicionar</button></div></div></Overlay>}

function FlexModal({activity,completion,busy,onClose,onResult}:{activity:Activity;completion:ActivityCompletion|undefined;busy:boolean;onClose:()=>void;onResult:(v:boolean)=>void}){return <Overlay><div className="bg-white rounded-[24px] p-5 w-[min(92vw,420px)] shadow-2xl"><div className="text-[18px] font-extrabold">Verificação Flex</div><div className="text-[14px] font-semibold mt-4">{activity.nome}</div>{activity.condicao&&<div className="mt-2 p-3 rounded-2xl bg-[#F7F6FC] text-[13px] text-[#6E7091]">Condição: {activity.condicao}</div>}<div className="text-[12px] text-[#6E7091] mt-4">A verificação sempre fica registrada. Só conta como atividade realizada quando a condição for verdadeira.</div>{completion&&<div className={`mt-3 text-[12px] font-bold ${completion.validacao_resultado?"text-[#12A87A]":"text-[#B57900]"}`}>Último resultado: {completion.validacao_resultado?"VERDADEIRA — contabilizada":"FALSA — não contabilizada"}</div>}<div className="grid grid-cols-2 gap-3 mt-5"><button disabled={busy} onClick={()=>onResult(false)} className="rounded-2xl py-3 font-extrabold bg-[#FFF8E8] text-[#B57900] active:scale-95 transition">Não</button><button disabled={busy} onClick={()=>onResult(true)} className="rounded-2xl py-3 font-extrabold bg-[#E8FAF4] text-[#087A58] active:scale-95 transition">Sim, condição verdadeira</button></div><button onClick={onClose} className="w-full mt-3 py-2 text-[12px] font-bold text-[#6E7091]">Cancelar</button></div></Overlay>}
