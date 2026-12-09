declare const db: Client;
interface Window {
  HaderNav: { more(): void };
}
type MenuEntry = [string, () => void, boolean?];
type NavTab = [string, string, () => void];
(() => {
  "use strict";
  const page = location.pathname.split("/").pop() || "index.html";
  const icons: Record<string, readonly [string, Record<string, string>][]> = {
  "calendar": [
    [
      "rect",
      {
        "x": "3",
        "y": "5",
        "width": "18",
        "height": "16",
        "rx": "3"
      }
    ],
    [
      "path",
      {
        "d": "M7 3v4m10-4v4M3 10h18m-13 6 3 3 5-6"
      }
    ]
  ],
  "check": [
    [
      "rect",
      {
        "x": "4",
        "y": "4",
        "width": "16",
        "height": "17",
        "rx": "3"
      }
    ],
    [
      "path",
      {
        "d": "M8 4V2h8v2m-8 9 3 3 5-6"
      }
    ]
  ],
  "people": [
    [
      "circle",
      {
        "cx": "9",
        "cy": "7",
        "r": "3"
      }
    ],
    [
      "path",
      {
        "d": "M2 21v-3a7 7 0 0 1 14 0v3m0-17a3 3 0 0 1 0 6m2 3c3 1 4 3 4 7"
      }
    ]
  ],
  "more": [
    [
      "circle",
      {
        "cx": "5",
        "cy": "12",
        "r": "1.5"
      }
    ],
    [
      "circle",
      {
        "cx": "12",
        "cy": "12",
        "r": "1.5"
      }
    ],
    [
      "circle",
      {
        "cx": "19",
        "cy": "12",
        "r": "1.5"
      }
    ]
  ],
  "home": [
    [
      "path",
      {
        "d": "m3 10 9-7 9 7v11h-6v-7H9v7H3z"
      }
    ]
  ],
  "message": [
    [
      "path",
      {
        "d": "M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"
      }
    ]
  ],
  "doctor": [
    [
      "circle",
      {
        "cx": "12",
        "cy": "6",
        "r": "3"
      }
    ],
    [
      "path",
      {
        "d": "M5 21v-4a7 7 0 0 1 14 0v4M9 13v4a3 3 0 0 0 6 0v-4"
      }
    ]
  ],
  "list": [
    [
      "rect",
      {
        "x": "4",
        "y": "3",
        "width": "16",
        "height": "18",
        "rx": "3"
      }
    ],
    [
      "path",
      {
        "d": "M8 8h8m-8 4h8m-8 4h8"
      }
    ]
  ]
};
  const svg = (k: string) => {
    const ns = "http://www.w3.org/2000/svg";
    const element = document.createElementNS(ns, "svg");
    const attributes = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
      "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" };
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    for (const [tag, values] of (Object.hasOwn(icons, k) ? icons[k] : icons.list) ?? []) {
      const part = document.createElementNS(ns, tag);
      for (const [name, value] of Object.entries(values)) part.setAttribute(name, value);
      element.append(part);
    }
    return element;
  };
  const $ = (id: string) => document.getElementById(id),
    scroll = (id: string) =>
      $(id)?.scrollIntoView({ behavior: "smooth", block: "start" }),
    link = (url: string) => {
      location.href = url;
    },
    click = (id: string) => $(id)?.click(),
    call = (name: string, ...args: unknown[]) => {
      const handler: unknown = Reflect.get(window, name);
      if (typeof handler === "function") handler(...args);
    };
  const toAdmin = (id: string) => {
    let btn = [...document.querySelectorAll(".side-link")].find((b) =>
      (b.getAttribute("onclick") || "").includes("'" + id + "'"),
    );
    call("showSection", id, btn);
    scroll(id);
  };
  const repTab = (name: string) => {
    const btn = [...document.querySelectorAll("nav.tabs button")].find((b) =>
      (b.getAttribute("onclick") || "").includes("'" + name + "'"),
    );
    call("showSection", name, btn);
    scroll(name + "Section");
  };
  const support: MenuEntry = ["الدعم الفني", () => link("visit-services.html")],
    notices: MenuEntry = ["الإشعارات", () => link("notifications.html")];
  const offersDialogs = new Map<string, () => void>();
  async function openOffers(audience: string) {
    try {
      const createOffersDialog = window.HaderCreateOffersDialog ??
        (await import("./portal-offers.js?v=3")).createOffersDialog;
      if (!visible()) return;
      if (!offersDialogs.has(audience))
        offersDialogs.set(
          audience,
          createOffersDialog(db, page === "admin.html", audience),
        );
      offersDialogs.get(audience)?.();
    } catch (error) {
      console.error("Unable to open offers", error);
      window.alert("تعذّر فتح العروض. حاول مرة أخرى.");
    }
  }
  const openDoctorOffers = () => openOffers("doctor");
  const openCenterOffers = () => openOffers("medical_center");
  const cfg: Record<
    string,
    { root: string; existing?: string; tabs?: NavTab[]; menu: MenuEntry[] }
  > = {
    "doctor.html": {
      root: "app",
      existing: ".doctor-nav",
      menu: [
        ["الدوام والأوقات", () => call("showDoctorPanel", "schedule")],
        ["تحديث الحجوزات", () => call("loadAppointments")],
        support,
        notices,
        ["تسجيل الخروج", () => call("logoutDoctor"), true],
      ],
    },
    "medical-center.html": {
      root: "dashboardSection",
      tabs: [
        ["home", "الرئيسية", () => scroll("centerName")],
        ["doctor", "الأطباء والحجوزات", () => scroll("doctorsContainer")],
        ["list", "عروض المراكز", openCenterOffers],
      ],
      menu: [
        ["تحديث البيانات", () => call("loadDashboard")],
        support,
        notices,
        ["تسجيل الخروج", () => call("logout"), true],
      ],
    },
    "representative.html": {
      root: "app",
      tabs: [
        ["doctor", "الأطباء", () => repTab("doctors")],
        ["calendar", "حجوزاتي", () => repTab("bookings")],
      ],
      menu: [
        ["تحديث البيانات", () => call("refreshAll")],
        support,
        notices,
        ["تسجيل الخروج", () => call("logout"), true],
      ],
    },
    "home-provider.html": {
      root: "dashboard",
      tabs: [
        ["home", "حسابي", () => scroll("name")],
        ["list", "الطلبات", () => scroll("requests")],
      ],
      menu: [
        ["تحديث الطلبات", () => click("refresh")],
        support,
        notices,
        ["تسجيل الخروج", () => click("logout"), true],
      ],
    },
    "admin.html": {
      root: "dashboard",
      tabs: [
        ["home", "الرئيسية", () => toAdmin("homeSection")],
        ["people", "المراجعون", () => toAdmin("patientsSection")],
        ["calendar", "الحجوزات", () => toAdmin("bookingsSection")],
        ["doctor", "الأطباء", () => toAdmin("manageDoctorsSection")],
      ],
      menu: [
        ["عروض الأطباء", openDoctorOffers],
        ["عروض المراكز الطبية", openCenterOffers],
        ["إضافة طبيب", () => toAdmin("doctorsSection")],
        ["إدارة المندوبين", () => toAdmin("representativesSection")],
        ["المراكز الطبية", () => toAdmin("medicalCentersAdminSection")],
        ["المختبرات والتمريض", () => link("home-admin.html")],
        ["صور الأطباء", () => link("admin-doctor-photos.html")],
        ["تحديث البيانات", () => call("refreshAll")],
        support,
        ["تسجيل الخروج", () => call("logout"), true],
      ],
    },
    "home-admin.html": {
      root: "panel",
      tabs: [
        ["home", "الإدارة", () => link("admin.html")],
        ["people", "مقدمو الخدمات", () => scroll("providers")],
        ["list", "إضافة مقدم", () => scroll("add")],
      ],
      menu: [support],
    },
    "admin-doctor-photos.html": {
      root: "panel",
      tabs: [
        ["home", "الإدارة", () => link("admin.html")],
        ["doctor", "صور الأطباء", () => scroll("panel")],
      ],
      menu: [["تسجيل الخروج", () => call("logout"), true]],
    },
    "admin-representatives.html": {
      root: "panel",
      tabs: [
        ["home", "الإدارة", () => link("admin.html")],
        ["people", "المندوبون", () => scroll("list")],
      ],
      menu: [["تحديث البيانات", () => call("loadRepresentatives")], support],
    },
  };
  const c = cfg[page];
  if (!c) return;
  const root = $(c.root);
  if (!root) return;
  const dialog = document.createElement("dialog");
  dialog.className = "hader-role-menu";
  dialog.setAttribute("aria-label", "المزيد");
  const h = document.createElement("h2");
  h.textContent = "المزيد";
  const grid = document.createElement("div");
  grid.className = "hader-role-menu-grid";
  dialog.append(h, grid);
  const make = (title: string, fn: () => void, danger = false) => {
    let b = document.createElement("button");
    b.type = "button";
    b.textContent = title;
    if (danger) b.className = "hader-logout";
    b.addEventListener("click", () => {
      dialog.close();
      fn();
    });
    return b;
  };
  for (const [t, f, d] of c.menu) grid.append(make(t, f, d));
  grid.append(make("إغلاق", () => {}));
  document.body.append(dialog);
  window.HaderNav = {
    more: () => {
      if (visible() && !dialog.open) dialog.showModal();
    },
  };
  const existingNav = c.existing
    ? document.querySelector<HTMLElement>(c.existing)
    : null;
  const nav = existingNav ?? document.createElement("nav");
  if (!existingNav) {
    nav.className = "hader-role-nav";
    nav.setAttribute("aria-label", "أقسام البوابة");
    const tabs: NavTab[] = [
      ...(c.tabs ?? []),
      ["more", "المزيد", () => window.HaderNav.more()],
    ];
    for (const [k, t, f] of tabs) {
      const b = document.createElement("button");
      b.type = "button";
      const i = document.createElement("span");
      i.className = "hader-nav-icon";
      i.replaceChildren(svg(k));
      const label = document.createElement("span");
      label.textContent = t;
      b.append(i, label);
      b.addEventListener("click", () => {
        if (k !== "more") {
          nav.querySelectorAll("button").forEach((n) => {
            n.classList.remove("active");
            n.removeAttribute("aria-current");
          });
          b.classList.add("active");
          b.setAttribute("aria-current", "page");
        }
        f();
      });
      nav.append(b);
    }
    nav.firstElementChild?.classList.add("active");
    document.body.append(nav);
  } else {
    nav
      .querySelectorAll<HTMLElement>("[data-icon]")
      .forEach((n) => n.replaceChildren(svg(n.dataset.icon ?? "list")));
  }
  if (page === "doctor.html" || page === "admin.html") {
    const button = document.createElement("button");
    button.type = "button";
    if (page === "doctor.html") {
      button.onclick = openDoctorOffers;
      const icon = document.createElement("span");
      icon.className = "hader-nav-icon";
      icon.append(svg("list"));
      const label = document.createElement("span");
      label.textContent = "عروض الأطباء";
      button.append(icon, label);
      nav.insertBefore(button, nav.lastElementChild);
    } else {
      button.className = "side-link";
      button.textContent = "عروض الأطباء";
      button.onclick = openDoctorOffers;
      const centers = document.createElement("button");
      centers.type = button.type;
      centers.className = button.className;
      centers.textContent = "عروض المراكز الطبية";
      centers.onclick = openCenterOffers;
      document.querySelector(".side-link")?.after(button, centers);
    }
  }
  function visible() {
    return (
      !!root &&
      !root.hidden &&
      !root.classList.contains("hidden") &&
      getComputedStyle(root).display !== "none"
    );
  }
  function sync() {
    const on = visible();
    nav.hidden = !on;
    document.body.classList.toggle("hader-role-ready", on);
    if (!on && dialog.open) dialog.close();
  }
  new MutationObserver(sync).observe(root, {
    attributes: true,
    attributeFilter: ["class", "style", "hidden"],
  });
  sync();
})();
