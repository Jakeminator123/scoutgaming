// Conversation visibility is independent of playback.
export function createDealerChatVisibility({ document, getToggle, scheduleInterfaceLayout }) {
  const log = () => document.querySelector('#chat-log');
  function setChatOpen(open) {
    log().classList.toggle('open', open);
    const toggle = getToggle();
    toggle?.setAttribute('aria-expanded', String(open));
    if (open && toggle) delete toggle.dataset.unread;
    scheduleInterfaceLayout();
  }
  function noteChatMessage(role) {
    const toggle = getToggle();
    if (role === 'user') setChatOpen(true);
    else if (!log().classList.contains('open') && toggle) toggle.dataset.unread = 'true';
  }
  return { setChatOpen, noteChatMessage };
}
