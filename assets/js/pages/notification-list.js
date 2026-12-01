"use strict";
function NotificationCard({ notice, markRead }) {
    const [saving, setSaving] = React.useState(false);
    async function save() {
        setSaving(true);
        try {
            await markRead(notice.id);
        }
        finally {
            setSaving(false);
        }
    }
    return React.createElement("article", null,
        React.createElement("strong", null, notice.title),
        React.createElement("p", null, notice.message),
        React.createElement("time", { dateTime: notice.created_at }, new Date(notice.created_at).toLocaleString("ar-IQ")),
        !notice.is_read && React.createElement(React.Fragment, null,
            React.createElement("br", null),
            React.createElement("button", { type: "button", disabled: saving, onClick: save }, "\u062A\u062D\u062F\u064A\u062F \u0643\u0645\u0642\u0631\u0648\u0621")));
}
const notificationContainer = document.getElementById("list");
if (!notificationContainer)
    throw new Error("Missing notification container");
const notificationRoot = ReactDOM.createRoot(notificationContainer);
function renderNotificationList(notices, markRead) {
    notificationRoot.render(notices.map(notice => React.createElement(NotificationCard, { key: notice.id, notice: notice, markRead: markRead })));
}
