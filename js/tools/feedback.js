import { h, toast, fmtDate, autoGrow, debounce, field, seg } from '../ui.js';
import { store } from '../store.js';
import { APP_VERSION, REPO } from '../version.js';

// Feedback goes to GitHub Issues: the app opens a pre-filled "New issue" page and the sender taps
// "Submit new issue". No keys or passwords are stored in the app.
const DRAFT = 'feedbackDraft';
const SENT = 'feedbackSent';
const ISSUES = `https://github.com/${REPO}/issues`;

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A2.5 2.5 0 0 1 4 13.5z"/><path d="M12 7v3.5M12 13h.01"/></svg>`;

function deviceInfo() {
  const ua = navigator.userAgent;
  const ios = ua.match(/OS (\d+)_(\d+)/);
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Other';
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  return `${device}${ios ? ` (iOS ${ios[1]}.${ios[2]})` : ''} · ${standalone ? 'home-screen app' : 'browser'} · ${window.innerWidth}×${window.innerHeight}`;
}

export default {
  id: 'feedback',
  title: 'Feedback',
  short: 'Suggest a feature or report a bug.',
  icon,
  render(root, _rest, ctx) {
    const d = { type: 'feature', tool: 'General', title: '', text: '', steps: '', name: '', ...store.get(DRAFT, {}) };
    const saveDraft = debounce(() => store.set(DRAFT, d), 300);

    const toolSel = h('select', {}, ['General', ...(ctx.tools || [])].map((t) => h('option', { value: t }, t)));
    toolSel.value = d.tool;
    toolSel.addEventListener('change', () => { d.tool = toolSel.value; saveDraft(); });
    const title = h('input', { type: 'text', value: d.title });
    const text = autoGrow(h('textarea', { style: 'min-height:120px;overflow:hidden;resize:none' }, d.text));
    const steps = autoGrow(h('textarea', { style: 'min-height:90px;overflow:hidden;resize:none', placeholder: '1. Open Score Logger\n2. Tap …\n3. …' }, d.steps));
    const name = h('input', { type: 'text', value: d.name, placeholder: 'Optional' });
    const stepsField = field('Steps to make it happen again', steps);
    for (const [el, k] of [[title, 'title'], [text, 'text'], [steps, 'steps'], [name, 'name']]) {
      el.addEventListener('input', () => { d[k] = el.value; saveDraft(); });
    }
    const applyType = () => {
      const bug = d.type === 'bug';
      stepsField.hidden = !bug;
      title.placeholder = bug ? 'e.g. Timer stops when the screen locks' : 'e.g. Show my best end in the summary';
      text.placeholder = bug ? 'What happened, and what did you expect to happen?' : 'Describe the idea and how it would help you.';
    };

    const buildIssue = () => {
      const bug = d.type === 'bug';
      const t = `${bug ? '[Bug]' : '[Feature]'} ${d.title.trim() || (bug ? 'Bug report' : 'Feature suggestion')}${d.tool !== 'General' ? ` – ${d.tool}` : ''}`;
      const lines = [
        `**Type:** ${bug ? 'Bug report' : 'Feature suggestion'}  `,
        `**Tool:** ${d.tool}`,
        '',
        '### Description',
        d.text.trim() || '_(no description)_',
      ];
      if (bug && d.steps.trim()) lines.push('', '### Steps to make it happen again', d.steps.trim());
      lines.push('', '---', '', `App v${APP_VERSION} · ${deviceInfo()} · ${new Date().toISOString().slice(0, 10)}`);
      if (d.name.trim()) lines.push('', `Sent by: ${d.name.trim()}`);
      const body = lines.join('\n');
      return { title: t, body, label: bug ? 'bug' : 'enhancement' };
    };
    const valid = () => {
      if (!d.title.trim() && !d.text.trim()) { toast('Write a title or a description first'); return false; }
      return true;
    };
    const markSent = (how, issue) => {
      store.set(SENT, [{ title: issue.title, date: new Date().toISOString(), how }, ...store.get(SENT, [])].slice(0, 50));
      Object.assign(d, { title: '', text: '', steps: '' });
      store.set(DRAFT, d);
      title.value = text.value = steps.value = '';
      drawSent();
    };

    const sendGitHub = () => {
      saveDraft.flush();
      if (!valid()) return;
      const issue = buildIssue();
      const url = `${ISSUES}/new?title=${encodeURIComponent(issue.title)}&body=${encodeURIComponent(issue.body)}&labels=${issue.label}`;
      window.open(url, '_blank', 'noopener');
      markSent('GitHub', issue);
      toast('GitHub opened – tap “Create” there to send it');
    };
    const copyText = async () => {
      saveDraft.flush();
      if (!valid()) return;
      const issue = buildIssue();
      const txt = `${issue.title}\n\n${issue.body}`;
      try {
        await navigator.clipboard.writeText(txt);
        toast('Copied – paste it into a message or email');
        markSent('copied', issue);
      } catch {
        prompt('Copy this text:', txt);
      }
    };

    const sentBox = h('div');
    const drawSent = () => {
      const sent = store.get(SENT, []);
      sentBox.replaceChildren(
        sent.length
          ? h('div', {},
              h('div', { class: 'section-title' }, 'Sent from this phone'),
              h('ul', { class: 'list' }, sent.slice(0, 10).map((s) =>
                h('li', {}, h('div', { class: 'li' }, h('div', { class: 'main' }, h('strong', {}, s.title), h('small', {}, `${fmtDate(s.date)} · ${s.how === 'GitHub' ? 'opened on GitHub' : 'copied'}`)))))))
          : '',
      );
    };

    root.append(
      seg([['feature', 'Suggest a feature'], ['bug', 'Report a bug']], d.type, (v) => { d.type = v; saveDraft(); applyType(); }),
      h('div', { class: 'card' },
        field('Which tool?', toolSel),
        field('Title', title),
        field('Description', text),
        stepsField,
        field('Your name', name)),
      h('button', { class: 'btn primary block', onclick: sendGitHub }, 'Send via GitHub'),
      h('p', { class: 'muted small', style: 'margin:8px 2px 12px' },
        'Opens GitHub with everything filled in – tap “Create” (or “Submit new issue”) to send it. You need a free GitHub account. App version and device type are added automatically to help find bugs.'),
      h('button', { class: 'btn block', onclick: copyText }, 'No GitHub account? Copy the text'),
      h('a', { class: 'btn ghost block', style: 'margin-top:10px', href: ISSUES, target: '_blank', rel: 'noopener' }, 'See all suggestions and bug reports'),
      sentBox,
    );
    applyType();
    drawSent();
    return () => saveDraft.flush();
  },
};
