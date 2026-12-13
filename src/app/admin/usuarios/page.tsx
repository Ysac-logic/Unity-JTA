import Link from "next/link";
import { Trash2, Check, UserCog } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { approveUser, deleteUser, updateUser } from "@/app/actions/users";
import { Avatar, Button, Card, EmptyState, Field, Input, PAGE_SIZE, PageHeader, Pager, Tag, btn, pageParam } from "@/components/ui";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { CpfInput } from "@/components/cpf-input";
import { UserForm } from "./user-form";

export const metadata = { title: "Usuários" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  await requireAdmin();
  const page = pageParam((await searchParams).pagina);
  // Paginado e sem o hash da senha (antes: todos os alunos, com todas as colunas, em uma única página).
  const [total, pending, users] = await Promise.all([
    db.user.count({ where: { role: "STUDENT" } }),
    db.user.count({ where: { role: "STUDENT", active: false } }),
    db.user.findMany({
      where: { role: "STUDENT" },
      orderBy: [{ active: "asc" }, { name: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: { id: true, name: true, email: true, cpf: true, phone: true, active: true },
    }),
  ]);

  return (
    <>
      <PageHeader eyebrow="Somente administrador" title="Usuários" description={`${total} aluno${total === 1 ? "" : "s"} com acesso à plataforma${pending ? ` · ${pending} aguardando aprovação` : ""}`} />

      <details className="mb-6 rounded-[var(--radius-card)] border border-line bg-surface">
        <summary className="flex h-14 cursor-pointer items-center px-4 font-semibold">Novo usuário</summary>
        <div className="border-t border-line p-4"><UserForm /></div>
      </details>

      {users.length === 0 ? (
        <EmptyState icon={UserCog} title="Nenhum usuário" description="Crie um usuário ou aguarde cadastros pela tela de login." />
      ) : (
        <Card className="divide-y divide-line overflow-hidden">
          {users.map((u) => (
            <div key={u.id}>
              <div className="flex items-center gap-3 p-4">
                <Avatar name={u.name} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{u.name}</p>
                  <p className="truncate text-sm text-muted">{u.email}</p>
                </div>
                {u.active ? <Tag tone="brand">Ativo</Tag> : <Tag>Pendente / inativo</Tag>}
                <Link href={`/admin/usuarios/${u.id}`} className={btn("secondary", "sm")}>Ver</Link>
              </div>
              <details className="group">
              <summary className="flex h-11 cursor-pointer items-center border-t border-line px-4 text-sm font-semibold text-brand-text">Editar</summary>
              <div className="space-y-4 border-t border-line bg-surface-2 p-4">
                <form action={updateUser.bind(null, u.id)} className="grid gap-3 sm:grid-cols-2">
                  <Field label="Nome"><Input name="name" defaultValue={u.name} required /></Field>
                  <Field label="E-mail"><Input name="email" type="email" defaultValue={u.email} required /></Field>
                  <Field label="CPF"><CpfInput defaultValue={u.cpf ?? ""} /></Field>
                  <Field label="Telefone"><Input name="phone" type="tel" defaultValue={u.phone ?? ""} /></Field>
                  <Field label="Nova senha" hint="Deixe vazio para manter."><Input name="password" minLength={8} maxLength={72} autoComplete="off" /></Field>
                  <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-2">
                    <input type="checkbox" name="active" defaultChecked={u.active} className="size-4 accent-[var(--color-brand)]" /> Acesso liberado
                  </label>
                  <div className="sm:col-span-2"><Button type="submit" size="sm">Salvar</Button></div>
                </form>
                <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                  {!u.active && (
                    <form action={approveUser.bind(null, u.id)}>
                      <Button type="submit" size="sm" variant="secondary"><Check aria-hidden className="size-4" /> Aprovar cadastro</Button>
                    </form>
                  )}
                  <form action={deleteUser.bind(null, u.id)}>
                    <ConfirmSubmit message={`Excluir ${u.name}? Treinos, histórico, fotos e financeiro do aluno serão apagados definitivamente.`} className={btn("ghost", "sm")}>
                      <Trash2 aria-hidden className="size-4" /> Excluir
                    </ConfirmSubmit>
                  </form>
                </div>
              </div>
              </details>
            </div>
          ))}
        </Card>
      )}
      <Pager page={page} total={total} href={(p) => `?pagina=${p}`} />
    </>
  );
}
