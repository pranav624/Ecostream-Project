(() => {
  'use strict';

  const FALLBACK_REPLY =
    "Sorry, I couldn't connect to the EcoStream assistant right now. Please try again in a moment!";
  const STARTER_PROMPTS = [
    'Easy ways to cut CO₂?',
    'How do EcoStream badges work?',
    'What is UN SDG 13?'
  ];

  let isOpen = false;
  let isSending = false;
  const history = [];

  function init() {
    if (document.getElementById('eco-chat-root')) return;

    const root = document.createElement('div');
    root.id = 'eco-chat-root';

    const panel = document.createElement('section');
    panel.className = 'eco-chat-panel';
    panel.id = 'eco-chat-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'EcoStream AI Assistant');
    panel.setAttribute('aria-hidden', 'true');

    const header = document.createElement('div');
    header.className = 'eco-chat-header';
    header.innerHTML =
      '<div class="eco-chat-brand">' +
        '<span class="eco-chat-avatar" aria-hidden="true">🌿</span>' +
        '<div>' +
          '<h2 class="eco-chat-title">EcoStream AI</h2>' +
          '<p class="eco-chat-subtitle">Ask about eco-actions, SDGs &amp; EcoStream</p>' +
        '</div>' +
      '</div>';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'eco-chat-close';
    closeBtn.setAttribute('aria-label', 'Close chat');
    closeBtn.textContent = '×';
    header.appendChild(closeBtn);

    const messagesEl = document.createElement('div');
    messagesEl.className = 'eco-chat-messages';
    messagesEl.setAttribute('aria-live', 'polite');

    const form = document.createElement('form');
    form.className = 'eco-chat-form';
    form.setAttribute('autocomplete', 'off');

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'eco-chat-input';
    input.placeholder = 'Ask about eco-actions or EcoStream...';
    input.maxLength = 1000;
    input.setAttribute('aria-label', 'Message EcoStream AI');

    const sendBtn = document.createElement('button');
    sendBtn.type = 'submit';
    sendBtn.className = 'eco-chat-send';
    sendBtn.textContent = 'Send';

    form.append(input, sendBtn);
    panel.append(header, messagesEl, form);

    const launcher = document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'eco-chat-launcher';
    launcher.setAttribute('aria-label', 'Open EcoStream AI Assistant');
    launcher.setAttribute('aria-expanded', 'false');
    launcher.setAttribute('aria-controls', 'eco-chat-panel');
    launcher.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>' +
      '</svg>';

    root.append(panel, launcher);
    document.body.appendChild(root);

    function scrollToBottom() {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function appendMessage(text, variant) {
      const bubble = document.createElement('div');
      bubble.className = 'eco-chat-msg eco-chat-msg--' + variant;
      bubble.textContent = text;
      messagesEl.appendChild(bubble);
      scrollToBottom();
      return bubble;
    }

    appendMessage(
      "Hi! I'm your EcoStream AI assistant. Ask me for everyday sustainability tips, SDG info, or help using EcoStream.",
      'bot'
    );

    const chipsWrap = document.createElement('div');
    chipsWrap.className = 'eco-chat-chips';
    STARTER_PROMPTS.forEach((promptText) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'eco-chat-chip';
      chip.textContent = promptText;
      chip.addEventListener('click', () => {
        if (isSending) return;
        chipsWrap.remove();
        sendMessage(promptText);
      });
      chipsWrap.appendChild(chip);
    });
    messagesEl.appendChild(chipsWrap);

    function setOpen(nextOpen) {
      isOpen = nextOpen;
      panel.classList.toggle('is-open', isOpen);
      panel.setAttribute('aria-hidden', String(!isOpen));
      launcher.setAttribute('aria-expanded', String(isOpen));
      launcher.setAttribute(
        'aria-label',
        isOpen ? 'Close EcoStream AI Assistant' : 'Open EcoStream AI Assistant'
      );
      if (isOpen) {
        scrollToBottom();
        setTimeout(() => input.focus(), 60);
      }
    }

    async function sendMessage(rawText) {
      const text = rawText.trim();
      if (!text || isSending) return;

      if (chipsWrap.isConnected) chipsWrap.remove();

      isSending = true;
      input.value = '';
      input.disabled = true;
      sendBtn.disabled = true;

      appendMessage(text, 'user');
      const loadingBubble = appendMessage('Thinking...', 'bot');
      loadingBubble.classList.add('eco-chat-msg--loading');

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text, history: history.slice(-6) })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || typeof data.reply !== 'string' || !data.reply.trim()) {
          throw new Error(data.error || 'Chat request failed');
        }
        const reply = data.reply.trim();
        loadingBubble.textContent = reply;
        loadingBubble.classList.remove('eco-chat-msg--loading');
        history.push({ role: 'user', text }, { role: 'model', text: reply });
        if (history.length > 12) history.splice(0, history.length - 12);
      } catch (_err) {
        loadingBubble.textContent = FALLBACK_REPLY;
        loadingBubble.classList.remove('eco-chat-msg--loading');
        loadingBubble.classList.add('eco-chat-msg--error');
      } finally {
        isSending = false;
        input.disabled = false;
        sendBtn.disabled = false;
        scrollToBottom();
        if (isOpen) input.focus();
      }
    }

    launcher.addEventListener('click', () => setOpen(!isOpen));
    closeBtn.addEventListener('click', () => setOpen(false));

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      sendMessage(input.value);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage(input.value);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen) {
        setOpen(false);
        launcher.focus();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
