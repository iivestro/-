"use strict";
function HaderBookingForm(props) {
    const h = React.createElement;
    const [date, setDate] = React.useState(props.days[0]?.value ?? "");
    const [notes, setNotes] = React.useState("");
    const [schedules, setSchedules] = React.useState(null);
    const [loadFailed, setLoadFailed] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [sent, setSent] = React.useState(false);
    const [message, setMessage] = React.useState("");
    const locked = React.useRef(false);
    const scheduleFor = (items, day) => items.find((s) => s.is_available &&
        Number(s.day_of_week) === new Date(day + "T12:00:00Z").getUTCDay());
    React.useEffect(() => {
        let active = true;
        props
            .loadSchedules()
            .then((items) => {
            if (!active)
                return;
            setSchedules(items);
            const first = props.days.find((day) => scheduleFor(items, day.value));
            if (first)
                setDate(first.value);
        })
            .catch(() => {
            if (active)
                setLoadFailed(true);
        });
        return () => {
            active = false;
        };
    }, [props]);
    const schedule = schedules && scheduleFor(schedules, date);
    const info = loadFailed
        ? "تعذر تحميل الدوام. اختر الطبيب مرة أخرى."
        : !schedules
            ? "جارٍ تحميل أيام الدوام..."
            : !schedule
                ? "لا يوجد دوام متاح في هذا اليوم."
                : "دوام الطبيب من " +
                    schedule.start_time.slice(0, 5) +
                    " إلى " +
                    schedule.end_time.slice(0, 5) +
                    " — " +
                    (schedule.unlimited_daily
                        ? "العدد اليومي غير محدد"
                        : "الحد اليومي: " + schedule.max_daily_patients + " مراجع") +
                    ". سيحدد الطبيب ساعة الحضور عند الموافقة.";
    async function submit(event) {
        event.preventDefault();
        if (locked.current || saving || sent || !schedule || loadFailed)
            return;
        locked.current = true;
        setSaving(true);
        setMessage("جارٍ إرسال طلب الحجز...");
        try {
            await props.submit(date, notes.trim());
            setSent(true);
            setMessage("تم إرسال طلبك. سيحدد الطبيب ساعة الحضور عند الموافقة.");
        }
        catch {
            setMessage("تعذر تأكيد إرسال الطلب. تحقق من حجوزاتي قبل إعادة المحاولة.");
        }
        finally {
            locked.current = false;
            setSaving(false);
        }
    }
    return h("form", { onSubmit: submit, dir: "rtl" }, h("h3", null, "حجز موعد مع الطبيب: " + props.name), h("p", { id: "scheduleMessage", className: "muted", role: "status" }, info), h("label", { htmlFor: "appointmentDate" }, "يوم المراجعة (اليوم أو غداً)"), h("select", {
        id: "appointmentDate",
        value: date,
        disabled: saving || sent,
        onChange: (e) => setDate(e.target.value),
    }, props.days.map((day) => h("option", { key: day.value, value: day.value }, day.label))), h("label", { htmlFor: "appointmentNotes" }, "ملاحظات (اختياري)"), h("textarea", {
        id: "appointmentNotes",
        rows: 3,
        maxLength: 1000,
        value: notes,
        disabled: saving || sent,
        onChange: (e) => setNotes(e.target.value),
    }), h("button", {
        id: "bookButton",
        type: "submit",
        disabled: !schedule || loadFailed || saving || sent,
    }, sent ? "تم إرسال الطلب" : "إرسال طلب الحجز"), h("p", { id: "bookingMessage", className: "msg", role: "status" }, message));
}
let haderBookingRoot = null;
function unmountHaderBooking() {
    haderBookingRoot?.unmount();
    haderBookingRoot = null;
}
function mountHaderBooking(container, props) {
    unmountHaderBooking();
    haderBookingRoot = ReactDOM.createRoot(container);
    haderBookingRoot.render(React.createElement(HaderBookingForm, props));
}
