/* Only the optional launcher passes a computer name, in a local URL fragment. */
const cleanGreetingName = value => Array.from(String(value || '').replace(/[\u0000-\u001f\u007f]/g, '')
  .replace(/\s+/g, ' ').trim()).slice(0, 80).join('');
let profileName = cleanGreetingName(getDeskSetting('name', ''));
const launchParams = new URLSearchParams(location.hash.split('?')[1] || '');
const macName = cleanGreetingName(launchParams.get('mac'));
if (launchParams.has('mac')) {
  try { history.replaceState(null, '', '#/'); } catch { /* local file history may be restricted */ }
}
function greetingName() { return profileName || macName; }
function greeting() {
  const hour = new Date().getHours();
  const label = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return greetingName() ? label + ', ' + greetingName() + '.' : label + '.';
}
function refreshGreeting() {
  const title = $('#home-greeting');
  if (title) title.textContent = greeting();
  refreshInitials();
}
function personalizeGreeting() {
  const input = h('input', {id: 'greeting-name', type: 'text', class: 'text full', maxlength: '80',
    autocomplete: 'off', placeholder: macName || 'Enter your name', value: profileName});
  const modal = openModal({
    title: 'Personalize your greeting',
    body: h('div', null,
      h('label', {class: 'greeting-label', for: 'greeting-name'}, 'Display name'), input,
      h('p', {class: 'hint'}, 'Your name stays in this browser. Leave it blank to ' +
        (macName ? 'use this Mac’s name for this session.' : 'hide your name.'))),
    actions: [{label: 'Cancel'}, {label: 'Save name', primary: true, run: () => {
      profileName = cleanGreetingName(input.value);
      saveDeskSetting('name', profileName);
      refreshGreeting();
    }}],
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('.primary', modal.card).click(); }
  });
}
setInterval(refreshGreeting, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshGreeting(); });
