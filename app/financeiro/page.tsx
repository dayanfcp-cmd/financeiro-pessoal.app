import { redirect } from "next/navigation";
import { getUser, getAccounts, getCards, getCategories, buildCategoryTree, getTransactions, getCommitments, getReceipts, getRecurringBills } from "@/lib/data/queries";
import { createClient } from "@/lib/supabase/server";
import { garantirContasDoMes } from "@/lib/data/faturas";
import { AppClient } from "@/components/app/AppClient";

// o botão "Buscar faturas" espera o script do Gmail responder
export const maxDuration = 60;

export default async function Home({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const { aba } = await searchParams;
  const user = await getUser();
  if (!user) {
    redirect("/entrar");
  }

  const now = new Date();
  const month = now.getMonth();
  const year = now.getFullYear();

  // cria os lugares "aguardando fatura" das contas fixas deste mês (não quebra a tela antes da migração 006)
  try {
    const supabase = await createClient();
    await garantirContasDoMes(supabase, user.id, year, month + 1);
  } catch {
    /* tabela de contas fixas ainda não existe */
  }

  const [accounts, cards, categories, transactions, commitments, receipts, recurringBills] = await Promise.all([
    getAccounts(),
    getCards(),
    getCategories(),
    getTransactions({ month, year }),
    getCommitments(),
    getReceipts(),
    getRecurringBills(),
  ]);

  const categoryTree = buildCategoryTree(categories);

  return (
    <AppClient
      accounts={accounts}
      cards={cards}
      categoryTree={categoryTree}
      initialTransactions={transactions}
      initialCommitments={commitments}
      initialReceipts={receipts}
      initialRecurringBills={recurringBills}
      initialMonth={month}
      initialYear={year}
      abaInicial={aba === "pagar" || aba === "cartoes" || aba === "mais" ? aba : "inicio"}
    />
  );
}
