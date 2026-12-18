/* The document page can only connect to the local scanner. Update checks
   and downloads live in a separate page, with a separate network policy. */
const FOLIO_VERSION = '@@FOLIO_VERSION@@';
const FOLIO_PROFILE = 'https://github.com/bl4ck0uc4st';
const FOLIO_REPO = FOLIO_PROFILE + '/folio';
const GLACIER_MARK = document.getElementById('glacier-mark').innerHTML.trim();

function folioLink(label, href, title) {
  return h('a', {class: 'folio-link', href, target: '_blank', rel: 'noopener noreferrer', title}, label);
}
function updateInfoRow() {
  return h('footer', {class: 'folio-version'},
    h('span', null, 'Made by ', folioLink('Vraj Patel', FOLIO_PROFILE, 'Vraj Patel on GitHub')),
    folioLink('Project on GitHub', FOLIO_REPO, 'Folio for Mac on GitHub'),
    h('span', {class: 'folio-build'}, 'Folio for Mac ' + FOLIO_VERSION,
      button('Updates', null, showUpdateInfo, 'btn quiet small', 'How to update Folio for Mac')));
}
function showUpdateInfo() {
  const check = folioLink('Check for updates', 'Update Folio.html#check=1&version=' + FOLIO_VERSION +
    '&theme=' + document.documentElement.dataset.theme, 'Open the local updater in a new tab');
  openModal({
    title: 'Folio for Mac ' + FOLIO_VERSION,
    body: h('div', {class: 'folio-update-info'},
      h('p', null, 'Folio.html works offline. The separate updater contacts GitHub to check for a newer version and verify the download.'),
      h('p', null, check, ' using the updater in your Folio folder. Save any work before installing a new version.'),
      h('p', null, 'To back up this copy and refresh the phone scanner too, open ', h('strong', null, 'Update Folio.command'), ' in Finder.'),
      h('p', {class: 'hint'}, 'If you only have the HTML file, get the complete package from the ', folioLink('Mac project', FOLIO_REPO, 'Open GitHub'), '.')),
    actions: [{label: 'Done', primary: true}],
  });
}
function showPrivacy() {
  openModal({
    title: 'Your files stay on this Mac',
    body: h('div', {class: 'local-privacy'},
      h('p', null, 'Folio processes your documents in this browser. You can edit, convert and save with Wi-Fi turned off.'),
      h('ul', null,
        h('li', null, 'The PDF workspace blocks internet requests. Only the optional scan helper on this Mac can receive local requests.'),
        h('li', null, 'Phone scans travel over your private Wi-Fi. Stop the scanner and close the tab to clear the session.'),
        h('li', null, 'Your browser can remember preferences, recent tool names and signatures you choose to save. Folio never stores PDF passwords on disk.'),
        h('li', null, 'For local copies, choose a folder outside iCloud Drive, Dropbox and other sync services.'),
        h('li', null, 'The separate updater contacts GitHub. It never sends documents, names, scans or signatures.')),
      button('Forget saved signatures', 'trash', () => {
        try { localStorage.removeItem(SIG_KEY); }
        catch { toast('This browser did not allow changes to saved signatures.', 'warn'); return; }
        sigCurrent.signature = null;
        sigCurrent.initials = null;
        toast('Saved signatures cleared. Signatures already placed on a page stay there.', 'ok');
      }, 'btn small')),
    actions: [{label: 'Done', primary: true}],
  });
}
