"use strict";
if (new URLSearchParams(location.search).get("from") === "patient") {
    document.getElementById("haderNotificationBack").href = "./patients.html";
    document.getElementById("haderNotificationBack").textContent =
        "العودة إلى بوابة المراجع";
}
