// Keep the simulator and campaign bundles separate. In particular, an explicit
// simulator URL must not also start the campaign's clock or boot a second GPU.
const params = new URLSearchParams(location.search);
const campaign = document.querySelector<HTMLElement>('.campaign')!;
const page = campaign.dataset.page!;
if (
  page === 'home' &&
  ['simulation', 'view', 'site', 'models', 'overlay', 'stage', 'profile', 'plan', 'seed', 'train'].some((k) =>
    params.has(k),
  )
) {
  campaign.remove();
  document.title = 'Sweetwater Road signal demo';
  void import('./main.ts');
} else {
  document.querySelector('.wrap')?.remove();
  const menu = campaign.querySelector<HTMLButtonElement>('.menu')!;
  function toggle(open: boolean) {
    menu.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    campaign.classList.toggle('menu-open', open);
  }
  menu.onclick = () => toggle(!campaign.classList.contains('menu-open'));
  campaign.querySelector('#context')!.addEventListener('click', () => toggle(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') toggle(false);
  });
  if (page === 'home' || page === 'petition')
    void import('./campaign/sign.ts').then((m) => m.startPetition(page === 'petition'));
  if (page === 'study') void import('./campaign/register.ts');
  if (page === 'demo' || page === 'home')
    void import('./campaign/runtime.ts').then((m) => {
      m.start(campaign, page);
      campaign.dataset.loaded = 'true';
    });
}
