import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { syncFinanceAlerts } from "@/lib/finance";
import { PageHeader } from "@/components/ui";
import { NotificationList } from "@/components/notification-list";
import { staffInbox } from "@/lib/access";

export const metadata = { title: "Notificações" };

export default async function StaffNotifications() {
  const user = await requireStaff();
  await syncFinanceAlerts();
  const items = await db.notification.findMany({ where: staffInbox(user.id), orderBy: { createdAt: "desc" }, take: 100 });
  return (
    <>
      <PageHeader eyebrow="Caixa da equipe" title="Notificações" description="Alertas da equipe e avisos endereçados a você." />
      <div className="max-w-2xl">
        <NotificationList items={items} />
      </div>
    </>
  );
}
