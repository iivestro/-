"use strict";
const haderAppointmentRoots = new Map();
const haderAppointmentLocks = new Set();
function haderRenderAppointmentRoot(container, element) {
    let root = haderAppointmentRoots.get(container);
    if (!root) {
        root = ReactDOM.createRoot(container);
        haderAppointmentRoots.set(container, root);
    }
    root.render(element);
}
function haderClearAppointmentRoots(container) {
    for (const [node, root] of haderAppointmentRoots) {
        if (node === container || container.contains(node)) {
            root.unmount();
            haderAppointmentRoots.delete(node);
        }
    }
}
function HaderAppointmentCard({ row, onAction, mountRecords, center, }) {
    const h = React.createElement;
    const [busy, setBusy] = React.useState(false);
    const [message, setMessage] = React.useState("");
    const records = React.useRef(null);
    React.useEffect(() => {
        const node = records.current;
        if (node && row.patientId && mountRecords)
            mountRecords(node, row.patientId);
        return () => {
            node?.replaceChildren();
        };
    }, [row.patientId, mountRecords]);
    async function run(action) {
        if (haderAppointmentLocks.has(row.id))
            return;
        haderAppointmentLocks.add(row.id);
        setBusy(true);
        setMessage("");
        try {
            await onAction(row.id, action);
        }
        catch {
            setMessage("تعذر تنفيذ الإجراء. حدّث الحجوزات قبل المحاولة مجدداً.");
        }
        finally {
            haderAppointmentLocks.delete(row.id);
            setBusy(false);
        }
    }
    const button = (label, action, className) => h("button", {
        type: "button",
        className,
        disabled: busy,
        onClick: () => {
            void run(action);
        },
    }, label);
    const pending = row.status === "pending";
    const accepted = row.status === "approved" || row.status === "confirmed";
    return h("div", { className: "appointment", "data-appointment-status": row.status }, h("strong", null, (center ? "المراجع: " : "طلب موعد من: ") + row.name), h("p", null, row.dateLabel), row.patientLabel && h("p", null, row.patientLabel), h("p", null, "ملاحظات: " + row.notes), h("span", { className: "tag" }, row.statusLabel), row.rejectionReason && h("p", null, "سبب الرفض: " + row.rejectionReason), mountRecords && h("div", { ref: records }), h("div", { className: center ? "appointment-actions" : "actions" }, pending && button("تأكيد وتحديد الساعة", "confirm", ""), pending && button("رفض الحجز", "reject", "reject btn btn-danger"), accepted && button("تغيير الموعد", "reschedule", "secondary"), accepted &&
        row.canComplete &&
        button("تسجيل الزيارة مكتملة", "complete", "complete")), message && h("p", { role: "alert" }, message));
}
function haderRenderAppointmentCards(container, rows, onAction, mountRecords, center = false) {
    haderRenderAppointmentRoot(container, React.createElement(React.Fragment, null, rows.length
        ? rows.map((row) => React.createElement(HaderAppointmentCard, {
            key: row.id,
            row,
            onAction,
            mountRecords,
            center,
        }))
        : React.createElement("p", null, "لا توجد حجوزات حالياً.")));
}
function haderRenderAdminAppointmentTable(container, rows) {
    const h = React.createElement;
    haderRenderAppointmentRoot(container, h(React.Fragment, null, rows.length
        ? rows.map((row) => h("tr", { key: row.id }, h("td", null, row.patient), h("td", null, row.phone), h("td", null, row.doctor), h("td", null, row.specialty), h("td", null, row.dateLabel), h("td", null, h("span", {
            className: "booking-status " +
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
        }, row.statusLabel))))
        : h("tr", null, h("td", { colSpan: 6, className: "empty-state" }, "لا توجد حجوزات مطابقة للبحث."))));
}
function HaderPatientBookingCard({ row, cancel, }) {
    const h = React.createElement;
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState("");
    async function run(event) {
        if (haderAppointmentLocks.has(row.key))
            return;
        haderAppointmentLocks.add(row.key);
        setBusy(true);
        setError("");
        const button = event.currentTarget;
        try {
            await cancel(row, button);
        }
        catch {
            setError("تعذر تأكيد الإلغاء. حدّث حجوزاتك قبل المحاولة.");
        }
        finally {
            haderAppointmentLocks.delete(row.key);
            setBusy(false);
        }
    }
    return h("article", { className: "doctor" }, h("strong", null, row.title), row.description && h("p", null, row.description), h("p", null, row.dateLabel), h("p", { className: row.statusClass }, row.statusLabel), row.queue && h("p", { className: "status-box status-pending" }, row.queue), row.rejection &&
        h("p", { className: "status-box status-rejected" }, "سبب الرفض: " + row.rejection), row.price && h("p", null, row.price), row.offer && h("p", { className: "muted" }, row.offer), row.canCancel &&
        h("button", {
            type: "button",
            className: "secondary",
            disabled: busy,
            onClick: run,
        }, "إلغاء الطلب"), error && h("p", { role: "alert" }, error));
}
function haderRenderPatientBookings(container, rows, warning, cancel) {
    const h = React.createElement;
    haderRenderAppointmentRoot(container, h(React.Fragment, null, warning && h("p", { className: "status-box status-pending" }, warning), rows.length
        ? rows.map((row) => h(HaderPatientBookingCard, { key: row.key, row, cancel }))
        : h("p", null, warning
            ? "لا توجد حجوزات أخرى متاحة للعرض."
            : "ليس لديك حجوزات أو طلبات حالياً.")));
}
