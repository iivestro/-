function portalErrorMessage(reason: unknown): string {
  return typeof reason === "object" && reason !== null && "message" in reason
    ? String(reason.message)
    : "";
}

/** Construct portal elements without interpreting data as HTML. */
function haderNode<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Readonly<Record<string, string>>,
  ...children: (Node | string | number | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (/^on/i.test(name)) throw new Error("Inline event attributes are forbidden");
    element.setAttribute(name, value);
  }
  for (const child of children) {
    if (child != null) element.append(typeof child === "number" ? String(child) : child);
  }
  return element;
}

function haderButton(label: string, className: string, action: (button: HTMLButtonElement) => unknown) {
  const button = haderNode("button", { type: "button", class: className }, label);
  button.addEventListener("click", () => { action(button); });
  return button;
}

function haderPhoto(value: string | null | undefined, fallback: string, alt = "") {
  if (value) {
    try {
      const url = new URL(value, location.href);
      if (url.protocol === "https:" || (url.protocol === "http:" && url.origin === location.origin))
        return haderNode("img", { src: url.href, alt, loading: "lazy" });
    } catch { /* Invalid image locations use the text fallback. */ }
  }
  return haderNode("span", {}, fallback);
}

function haderStat(label: string, value: number) {
  return haderNode("div", { class: "admin-mini-stat" },
    haderNode("span", {}, label), haderNode("strong", {}, value));
}

function haderDetail(label: string, value: string | number | Node, direction = "") {
  return haderNode("div", { class: "admin-detail" },
    haderNode("small", {}, label),
    haderNode("strong", direction ? { dir: direction } : {}, value));
}
