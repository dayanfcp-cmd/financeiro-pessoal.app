import { redirect } from "next/navigation";
import { getMeuPerfil } from "@/lib/data/household-queries";
import { ArClient } from "@/components/app/ArClient";

export default async function ArPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  const perfil = await getMeuPerfil();
  if (!perfil) redirect("/entrar");
  if (!perfil.modulos.includes("ar")) redirect("/");
  return <ArClient souDono={perfil.papel === "dono"} erro={erro} />;
}
