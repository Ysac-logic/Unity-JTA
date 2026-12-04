import { requireStaff } from "@/lib/auth";
import { listClients, listTrainers } from "@/lib/clients";
import { PageHeader } from "@/components/ui";
import { ClientList } from "./client-list";

export const metadata = { title: "Novos Clientes" };

export default async function NewClientsPage() {
  const user = await requireStaff();
  const [rows, trainers] = await Promise.all([listClients(user), listTrainers()]);
  const pending = rows.filter((r) => r.pending).length;
  return (
    <>
      <PageHeader eyebrow="Central compartilhada" title="Novos Clientes" description={`${pending} aguardando confirmação. A lista atualiza sozinha para toda a equipe.`} />
      <ClientList rows={rows} viewerId={user.id} isAdmin={user.role === "ADMIN"} trainers={trainers} />
    </>
  );
}
