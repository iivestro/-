function bindPortalControls(
  actions: Record<
    string,
    readonly [event: 'click' | 'input', handle: (control: HTMLElement) => unknown]
  >,
): void {
  for (const control of document.querySelectorAll<HTMLElement>('[data-hader-action]')) {
    const name = control.dataset.haderAction ?? '';
    if (!Object.hasOwn(actions, name)) continue;
    const action = actions[name];
    if (!action) continue;
    const [event, handle] = action;
    control.addEventListener(event, () => {
      handle(control);
    });
  }
}
