import test from 'node:test';
import assert from 'node:assert/strict';
import { createDealerChatVisibility } from '../../../services/game/public/dealer-chat-controls.mjs';

function harness(studioPreview = null) {
  let open = false, layouts = 0;
  const chatToggle = { dataset: { unread: '1' }, attributes: {}, setAttribute(key, value) { this.attributes[key] = value; } };
  const controls = createDealerChatVisibility({ studioPreview, getToggle:()=>chatToggle, scheduleInterfaceLayout:()=>{layouts++;},
    document:{querySelector:() => ({ classList: { contains:()=>open, toggle: (_name, value) => { open = value; } } })} });
  return { set: controls.setChatOpen, isOpen: () => open, message:controls.noteChatMessage, chatToggle, get layouts(){return layouts;} };
}

test('conversation opens and closes on request with accessible state and cleared unread status', () => {
  const h = harness();
  for (const requested of [true, false, false, true, false]) {
    h.set(requested);
    assert.equal(h.isOpen(), requested);
    assert.equal(h.chatToggle.attributes['aria-expanded'], String(requested));
    assert.equal(h.chatToggle.dataset.unread, undefined);
  }
  assert.equal(h.layouts,5,'opening and closing the chat requests fresh control placement');
});

test('Studio preview cannot expose chat through ordinary open or close controls', () => {
  const h = harness({ sessionId: 'preview-fixture' });
  for (const requested of [true, false, true]) {
    h.set(requested);
    assert.equal(h.isOpen(), false);
    assert.deepEqual(h.chatToggle.attributes, {});
    assert.equal(h.chatToggle.dataset.unread, '1');
  }
  assert.equal(h.layouts,0);
});

test('incoming replies preserve open conversations and mark closed conversations unread',()=>{
 const h=harness();h.set(true);h.message('dealer');assert.equal(h.isOpen(),true);assert.equal(h.chatToggle.dataset.unread,undefined);
 h.set(false);h.message('dealer');assert.equal(h.isOpen(),false);assert.equal(h.chatToggle.dataset.unread,'true');
 h.message('user');assert.equal(h.isOpen(),true);assert.equal(h.chatToggle.dataset.unread,undefined);
 const preview=harness({sessionId:'preview'});preview.message('user');assert.equal(preview.isOpen(),false);
});
