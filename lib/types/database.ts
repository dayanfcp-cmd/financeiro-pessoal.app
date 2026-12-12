export type AccountType = "corrente" | "poupanca" | "cartao" | "carteira" | "investimento";
export type TransactionType = "receita" | "despesa" | "transferencia";
export type TransactionStatus = "efetivada" | "prevista";
export type CommitmentStatus = "pendente" | "pago" | "vencido" | "cancelado";

export interface Account { id:string; user_id:string; nome:string; tipo:AccountType; instituicao:string|null; saldo_inicial:number; ativo:boolean; }
export interface Card { id:string; user_id:string; account_id:string; limite:number; dia_fechamento:number|null; melhor_dia_compra:number|null; dia_vencimento:number|null; }
export interface Category { id:string; user_id:string; nome:string; parent_id:string|null; cor:string|null; icone:string|null; is_sistema:boolean; }
export interface Source { id:string; user_id:string; tipo:"manual"|"arquivo"|"banco"|"consumo"|"fiscal"; descricao:string; }
export interface Transaction { id:string; user_id:string; account_id:string; data:string; valor:number; tipo:TransactionType; descricao_original:string|null; descricao_normalizada:string|null; category_id:string|null; source_id:string|null; dedup_key:string; transfer_group_id:string|null; status:TransactionStatus; }
export interface CategoryTree extends Category { subs:Category[]; }
export interface Commitment { id:string; user_id:string; nome:string; category_id:string|null; valor:number; data_vencimento:string; referencia:string|null; account_id:string|null; source_id:string|null; status:CommitmentStatus; dedup_key:string|null; matched_transaction_id:string|null;
  // central de contas (migração 006) — opcionais até a migração rodar
  recurring_bill_id?:string|null; competencia?:string|null; pix_copia_cola?:string|null; linha_digitavel?:string|null;
  beneficiario?:string|null; origem?:"manual"|"pdf"|"email"|"fixa"; aguardando_fatura?:boolean; email_message_id?:string|null;
  pago_em?:string|null; receipt_id?:string|null; updated_at?:string; }
export type FormaPagamento = "pix" | "boleto" | "debito_automatico" | "outro";
export interface RecurringBill { id:string; user_id:string; nome:string; category_id:string|null; dia_vencimento:number; valor_estimado:number|null; forma:FormaPagamento; remetente_email:string|null; ativo:boolean; }
export interface Receipt { id:string; user_id:string; storage_path:string; transaction_id:string|null; valor:number|null; data:string|null; estabelecimento:string|null; }

/* ===================== Home Care (KAD) — multi-usuário ===================== */
export type HouseholdRole = "dono" | "membro";
export type ModuloId = "financeiro" | "atividades" | "usuarios" | "ar";
export type Recorrencia = "diario" | "semanal" | "personalizado";
export type ActivityType = "normal" | "flex";
export type ActivityPeriod = "matutino" | "vespertino" | "noturno";
export interface Profile { id:string; household_id:string; nome:string; username:string|null; avatar_url?:string|null; cor:string; papel:HouseholdRole; modulos:ModuloId[]; }
export interface Activity { id:string; household_id:string; nome:string; tipo:ActivityType; condicao:string|null; recorrencia:Recorrencia; dias_semana:number[]|null; responsavel:string|null; criado_por:string|null; periodo:ActivityPeriod; ativo:boolean; }
export interface ActivityCompletion { id:string; activity_id:string; household_id:string; data:string; feito_por:string|null; validacao_resultado?:boolean|null; verificado_em?:string|null; }
export interface ActivityOccurrenceOverride { id:string; household_id:string; activity_id:string; original_date:string; target_date:string; created_by:string|null; created_at:string; }
export interface ShoppingItem { id:string; household_id:string; nome:string; responsavel:string|null; comprado:boolean; criado_por:string|null; }
