// SV2-838 (Oleh, 12 Nov): "Table chat" and the header's chat icon SHOW the chat on every layout. Before, Table chat only
// toggled the phone drawer's class, so on a wide window - where the chat column always shows (the classic layout, also
// what ?layout=mobile gives above 820 px) - it merely lit up, and with Demo information open neither button brought
// the chat back: the panel stayed, the log stayed hidden. Table chat is the chat's tab next to Demo information: tapping
// it closes Demo information and shows the chat; on a phone a second tap on the open drawer still folds it.
// Pure decisions, app.js applies them to the DOM.

/** A tap on "Table chat". */
export function tableChatTap({ phone, demoOpen, chatOpen }) {
  if (demoOpen) return { closeDemo: true, chatOpen: true };
  if (phone && chatOpen) return { closeDemo: false, chatOpen: false };
  return { closeDemo: false, chatOpen: true };
}

/** A tap on the header's chat icon: a closed panel comes back first, Demo information gives way to the chat,
 *  otherwise a phone folds an open drawer and opens a closed one; a wide window just shows the chat. */
export function chatIconTap({ phone, panelClosed, demoOpen, chatOpen }) {
  if (demoOpen) return { showPanel: panelClosed, closeDemo: true, chatOpen: true, focus: true };
  if (panelClosed) return { showPanel: true, closeDemo: false, chatOpen: phone ? true : chatOpen, focus: true };
  if (phone && chatOpen) return { showPanel: false, closeDemo: false, chatOpen: false, focus: false };
  return { showPanel: false, closeDemo: false, chatOpen: true, focus: true };
}
