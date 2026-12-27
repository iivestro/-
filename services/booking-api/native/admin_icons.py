"""Static, meaningful outline icons for the HADER administration surfaces."""
ICONS = {
    "overview": "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    "patients": "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M17 14a5 5 0 0 1 5 5v2",
    "doctors": "M4 3v6a6 6 0 0 0 12 0V3M3 3h3M14 3h3M10 15v1a5 5 0 0 0 10 0v-1M20 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5",
    "centers": "M4 21V3h16v18M2 21h20M9 21v-5h6v5M12 6v6M9 9h6",
    "center_doctors": "M3 21V4h12v17M2 21h14M7 7h4M9 5v4M17 14a3 3 0 1 0 0-6 3 3 0 0 0 0 6M14 21v-2a4 4 0 0 1 8 0v2",
    "add_doctor": "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M3 21v-3a6 6 0 0 1 12 0v3M19 9v8M15 13h8",
    "talk": "M21 11a8 8 0 0 1-8 8H6l-3 3V11a9 9 0 0 1 18 0M12 7v8M8 11h8",
    "notifications": "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
    "support": "M3 13v-2a9 9 0 0 1 18 0v2M3 12h3v7H3zM18 12h3v7h-3zM18 19v2h-6",
    "complaints": "M3 4h18v13H9l-6 5zM12 7v5M12 14h.01",
    "offers": "M3 3h8l10 10-8 8L3 11V3M7 7h.01",
    "rep-admin": "M3 7h18v14H3zM8 7V3h8v4M3 13h18M10 13v3h4v-3",
    "home-admin": "M3 11l9-8 9 8v10H3zM12 11v6M9 14h6",
    "lab": "M9 3h6M10 3v7L4 20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1l-6-10V3M7 15h10",
    "nursing": "M20.8 5.8a5.5 5.5 0 0 0-7.8 0L12 7l-1-1.2a5.5 5.5 0 0 0-7.8 7.8L12 22l8.8-8.4a5.5 5.5 0 0 0 0-7.8M7 13h3l2-4 2 6 2-2h2",
    "hospital": "M2 8h12v10H2zM14 11h4l4 4v3h-2M14 18h2M5 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0M16 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0M8 10v6M5 13h6M8 8V4h4v4",
    "services": "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
    "bookings": "M3 6h18v15H3zM7 3v6M17 3v6M3 11h18M8 16l3 3 5-5",
    "metrics": "M4 3v17h17M8 16v-4M13 16V8M18 16V5",
    "accounts": "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2",
    "privacy": "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11M8 12l3 3 5-6",
    "managers": "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11M12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4M8 16a4 4 0 0 1 8 0",
    "logout": "M10 3H4v18h6M9 12h12M17 8l4 4-4 4",
    "refresh": "M20 8a8 8 0 1 0 1 7M20 3v5h-5",
}


def icon(key):
    return ICONS.get(key, ICONS["services"])
