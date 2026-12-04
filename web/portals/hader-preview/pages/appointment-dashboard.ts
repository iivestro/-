type HaderAppointmentAction = "confirm" | "reject" | "reschedule" | "complete";
interface HaderAppointmentRow {
  id: string;
  patientId?: string;
  name: string;
  dateLabel: string;
  patientLabel?: string;
  notes: string;
  status: string;
  statusLabel: string;
  rejectionReason?: string | null;
  canComplete: boolean;
}
type HaderAppointmentHandler = (
  id: string,
  action: HaderAppointmentAction,
) => Promise<void>;
type HaderRecordsMount = (node: HTMLElement, patientId: string) => void;
interface HaderAppointmentCardProps {
  row: HaderAppointmentRow;
  onAction: HaderAppointmentHandler;
  mountRecords?: HaderRecordsMount;
  center: boolean;
}
interface HaderAdminAppointmentRow {
  id: string;
  patient: string;
  phone: string;
  doctor: string;
  specialty: string;
  dateLabel: string;
  status: string;
  statusLabel: string;
}
const haderAppointmentRoots = new Map<
  HTMLElement,
  ReturnType<typeof import("react-dom/client").createRoot>
>();
const haderAppointmentLocks = new Set<string>();
function haderRenderAppointmentRoot(
  container: HTMLElement,
  element: React.ReactNode,
) {
  let root = haderAppointmentRoots.get(container);
  if (!root) {
    root = (
      ReactDOM as typeof ReactDOM &
        Pick<typeof import("react-dom/client"), "createRoot">
    ).createRoot(container);
    haderAppointmentRoots.set(container, root);
  }
  root.render(element);
}
function haderClearAppointmentRoots(container: HTMLElement) {
  for (const [node, root] of haderAppointmentRoots) {
    if (node === container || container.contains(node)) {
      root.unmount();
      haderAppointmentRoots.delete(node);
    }
  }
}
function HaderAppointmentCard({
  row,
  onAction,
  mountRecords,
  center,
}: HaderAppointmentCardProps) {
  const h = React.createElement;
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const records = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const node = records.current;
    if (node && row.patientId && mountRecords)
      mountRecords(node, row.patientId);
    return () => {
      node?.replaceChildren();
    };
  }, [row.patientId, mountRecords]);
  async function run(action: HaderAppointmentAction) {
    if (haderAppointmentLocks.has(row.id)) return;
    haderAppointmentLocks.add(row.id);
    setBusy(true);
    setMessage("");
    try {
      await onAction(row.id, action);
    } catch {
      setMessage("تعذر تنفيذ الإجراء. حدّث الحجوزات قبل المحاولة مجدداً.");
    } finally {
      haderAppointmentLocks.delete(row.id);
      setBusy(false);
    }
  }
  const button = (
    label: string,
    action: HaderAppointmentAction,
    className: string,
  ) =>
    h(
      "button",
      {
        type: "button",
        className,
        disabled: busy,
        onClick: () => {
          void run(action);
        },
      },
      label,
    );
  const pending = row.status === "pending";
  const accepted = row.status === "approved" || row.status === "confirmed";
  return h(
    "div",
    { className: "appointment", "data-appointment-status": row.status },
    h("strong", null, (center ? "المراجع: " : "طلب موعد من: ") + row.name),
    h("p", null, row.dateLabel),
    row.patientLabel && h("p", null, row.patientLabel),
    h("p", null, "ملاحظات: " + row.notes),
    h("span", { className: "tag" }, row.statusLabel),
    row.rejectionReason && h("p", null, "سبب الرفض: " + row.rejectionReason),
    mountRecords && h("div", { ref: records }),
    h(
      "div",
      { className: center ? "appointment-actions" : "actions" },
      pending && button("تأكيد وتحديد الساعة", "confirm", ""),
      pending && button("رفض الحجز", "reject", "reject btn btn-danger"),
      accepted && button("تغيير الموعد", "reschedule", "secondary"),
      accepted &&
        row.canComplete &&
        button("تسجيل الزيارة مكتملة", "complete", "complete"),
    ),
    message && h("p", { role: "alert" }, message),
  );
}
function haderRenderAppointmentCards(
  container: HTMLElement,
  rows: HaderAppointmentRow[],
  onAction: HaderAppointmentHandler,
  mountRecords?: HaderRecordsMount,
  center = false,
) {
  haderRenderAppointmentRoot(
    container,
    React.createElement(
      React.Fragment,
      null,
      rows.length
        ? rows.map((row) =>
            React.createElement(HaderAppointmentCard, {
              key: row.id,
              row,
              onAction,
              mountRecords,
              center,
            }),
          )
        : React.createElement("p", null, "لا توجد حجوزات حالياً."),
    ),
  );
}
function haderRenderAdminAppointmentTable(
  container: HTMLElement,
  rows: HaderAdminAppointmentRow[],
) {
  const h = React.createElement;
  haderRenderAppointmentRoot(
    container,
    h(
      React.Fragment,
      null,
      rows.length
        ? rows.map((row) =>
            h(
              "tr",
              { key: row.id },
              h("td", null, row.patient),
              h("td", null, row.phone),
              h("td", null, row.doctor),
              h("td", null, row.specialty),
              h("td", null, row.dateLabel),
              h(
                "td",
                null,
                h(
                  "span",
                  {
                    className:
                      "booking-status " +
                      ([
                        "pending",
                        "approved",
                        "confirmed",
                        "completed",
                        "cancelled",
                        "rejected",
                      ].includes(row.status)
                        ? row.status
                        : ""),
                  },
                  row.statusLabel,
                ),
              ),
            ),
          )
        : h(
            "tr",
            null,
            h(
              "td",
              { colSpan: 6, className: "empty-state" },
              "لا توجد حجوزات مطابقة للبحث.",
            ),
          ),
    ),
  );
}
interface HaderPatientBookingRow {
  key: string;
  id: string;
  kind: "doctor" | "center" | "home";
  title: string;
  dateLabel: string;
  statusLabel: string;
  statusClass?: string;
  description?: string;
  queue?: string;
  rejection?: string | null;
  price?: string;
  offer?: string;
  canCancel: boolean;
}
type HaderPatientCancel = (
  row: HaderPatientBookingRow,
  button: HTMLButtonElement,
) => Promise<void>;
function HaderPatientBookingCard({
  row,
  cancel,
}: {
  row: HaderPatientBookingRow;
  cancel: HaderPatientCancel;
}) {
  const h = React.createElement;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  async function run(event: React.MouseEvent<HTMLButtonElement>) {
    if (haderAppointmentLocks.has(row.key)) return;
    haderAppointmentLocks.add(row.key);
    setBusy(true);
    setError("");
    const button = event.currentTarget;
    try {
      await cancel(row, button);
    } catch {
      setError("تعذر تأكيد الإلغاء. حدّث حجوزاتك قبل المحاولة.");
    } finally {
      haderAppointmentLocks.delete(row.key);
      setBusy(false);
    }
  }
  return h(
    "article",
    { className: "doctor" },
    h("strong", null, row.title),
    row.description && h("p", null, row.description),
    h("p", null, row.dateLabel),
    h("p", { className: row.statusClass }, row.statusLabel),
    row.queue && h("p", { className: "status-box status-pending" }, row.queue),
    row.rejection &&
      h(
        "p",
        { className: "status-box status-rejected" },
        "سبب الرفض: " + row.rejection,
      ),
    row.price && h("p", null, row.price),
    row.offer && h("p", { className: "muted" }, row.offer),
    row.canCancel &&
      h(
        "button",
        {
          type: "button",
          className: "secondary",
          disabled: busy,
          onClick: run,
        },
        "إلغاء الطلب",
      ),
    error && h("p", { role: "alert" }, error),
  );
}
function haderRenderPatientBookings(
  container: HTMLElement,
  rows: HaderPatientBookingRow[],
  warning: string,
  cancel: HaderPatientCancel,
) {
  const h = React.createElement;
  haderRenderAppointmentRoot(
    container,
    h(
      React.Fragment,
      null,
      warning && h("p", { className: "status-box status-pending" }, warning),
      rows.length
        ? rows.map((row) =>
            h(HaderPatientBookingCard, { key: row.key, row, cancel }),
          )
        : h(
            "p",
            null,
            warning
              ? "لا توجد حجوزات أخرى متاحة للعرض."
              : "ليس لديك حجوزات أو طلبات حالياً.",
          ),
    ),
  );
}
