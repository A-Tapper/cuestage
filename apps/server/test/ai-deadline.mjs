import assert from 'node:assert/strict';
import { assistSlidesWithAi } from '../dist/ai/aiClient.js';

// Model a slow provider without waiting minutes or using real credentials.
const originalTimeout = AbortSignal.timeout;
const originalFetch = globalThis.fetch;
const opts = { provider:'openai', model:'mock', apiKey:'dummy-test', action:'improve-slide', prompt:'edit',
  currentSlide:{ id:'slide', layout:'canvas', data:{elements:[]}, speakerNotes:'' } };
let responseTime, deadline, timer;
try {
  AbortSignal.timeout = ms => {
    deadline = ms;
    timer = new AbortController();
    return timer.signal;
  };
  globalThis.fetch = async (_, {signal}) => {
    if (responseTime > deadline) {
      timer.abort(new DOMException('timeout', 'TimeoutError'));
      signal.throwIfAborted();
    }
    return Response.json({choices:[{message:{content:JSON.stringify({data:{elements:[]},speakerNotes:'updated'})}}]});
  };
  responseTime = 95_000;
  assert.equal((await assistSlidesWithAi(opts)).slide.speakerNotes,'updated');
  assert.equal(deadline,150_000);
  responseTime = 151_000;
  await assert.rejects(assistSlidesWithAi(opts),e=>e.status===504 && e.message.includes('150 с') && !e.message.includes(opts.apiKey));
  console.log('PASS: slow slide edit and localized deadline');
} finally {
  AbortSignal.timeout = originalTimeout;
  globalThis.fetch = originalFetch;
}
