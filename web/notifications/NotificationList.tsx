interface Notice {
  id: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

type MarkRead = (id: string) => Promise<void>;

function NotificationCard({ notice, markRead }: { notice: Notice; markRead: MarkRead }) {
  const [saving, setSaving] = React.useState(false);
  async function save() {
    setSaving(true);
    try {
      await markRead(notice.id);
    } finally {
      setSaving(false);
    }
  }
  return <article>
    <strong>{notice.title}</strong>
    <p>{notice.message}</p>
    <time dateTime={notice.created_at}>{new Date(notice.created_at).toLocaleString("ar-IQ")}</time>
    {!notice.is_read && <><br/><button type="button" disabled={saving} onClick={save}>تحديد كمقروء</button></>}
  </article>;
}

const notificationContainer = document.getElementById("list");
if (!notificationContainer) throw new Error("Missing notification container");
const notificationRoot = (ReactDOM as typeof ReactDOM & Pick<typeof import("react-dom/client"), "createRoot">).createRoot(notificationContainer);

function renderNotificationList(notices: Notice[], markRead: MarkRead) {
  notificationRoot.render(notices.map(notice =>
    <NotificationCard key={notice.id} notice={notice} markRead={markRead}/>
  ));
}
