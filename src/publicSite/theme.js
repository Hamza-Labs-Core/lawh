// Sets the saved light/dark theme before first paint without altering server-rendered language/direction.
{
  const root = document.documentElement;
  let mode = root.dataset.mode === 'light' ? 'light' : 'dark';
  try {
    const saved = localStorage.getItem('lawh-mode');
    if (saved === 'light' || saved === 'dark') mode = saved;
    else if (matchMedia('(prefers-color-scheme: light)').matches) mode = 'light';
  } catch {}
  root.dataset.mode = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', mode === 'light' ? '#f6f4ef' : '#12161a');
}
