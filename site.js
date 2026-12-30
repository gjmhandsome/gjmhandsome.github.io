(() => {
    const showLinkedNote = () => {
        const target = document.getElementById(location.hash.slice(1));
        const excerpt = target?.matches('article[data-note]') && target.querySelector('details');
        if (excerpt)
            excerpt.open = true;
    };
    showLinkedNote();
    window.addEventListener('hashchange', showLinkedNote);
    const root = document.documentElement;
    const header = document.querySelector('.site-header');
    const bar = document.querySelector('.header-inner');
    const brand = document.querySelector('.brand');
    const theme = document.querySelector('.theme-toggle');
    const menu = document.querySelector('.menu-toggle');
    const nav = document.querySelector('#main-nav');
    if (!header || !bar || !brand || !theme || !menu || !nav)
        return;
    const device = matchMedia('(prefers-color-scheme: dark)');
    const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : device.matches;
    const labelTheme = () => {
        theme.setAttribute('aria-label', isDark() ? 'Switch to light mode' : 'Switch to dark mode');
    };
    theme.addEventListener('click', () => {
        root.dataset.theme = isDark() ? 'light' : 'dark';
        labelTheme();
        try {
            localStorage.setItem('portfolio-theme', root.dataset.theme);
        }
        catch {
        }
    });
    device.addEventListener('change', labelTheme);
    labelTheme();
    const setOpen = (open) => {
        if (!open && compact && nav.contains(document.activeElement))
            menu.focus();
        menu.setAttribute('aria-expanded', String(open));
        header.toggleAttribute('data-open', open);
    };
    menu.addEventListener('click', () => setOpen(!header.hasAttribute('data-open')));
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && header.hasAttribute('data-open')) {
            menu.focus();
            setOpen(false);
        }
    });
    header.addEventListener('click', event => {
        if (event.target instanceof Element && event.target.closest('a') && header.hasAttribute('data-open')) {
            setOpen(false);
        }
    });
    document.querySelector('.skip-link')?.addEventListener('click', () => setOpen(false));
    const wide = matchMedia('(min-width: 56.25em)');
    let compact;
    const layout = () => {
        const next = !wide.matches || bar.clientWidth < 44 * parseFloat(getComputedStyle(root).fontSize);
        if (next === compact)
            return;
        const active = document.activeElement;
        compact = next;
        header.toggleAttribute('data-compact', compact);
        if (compact) {
            if (nav.contains(active))
                menu.focus();
            menu.after(nav);
        }
        else {
            theme.before(nav);
            if (active === menu)
                theme.focus();
            else if (active instanceof HTMLElement && nav.contains(active))
                active.focus();
        }
        setOpen(false);
    };
    wide.addEventListener('change', layout);
    const observer = new ResizeObserver(() => requestAnimationFrame(layout));
    observer.observe(bar);
    observer.observe(brand);
    layout();
    root.classList.add('js');
    header.setAttribute('data-ready', '');
    requestAnimationFrame(() => requestAnimationFrame(() => root.setAttribute('data-interactive', '')));
})();
