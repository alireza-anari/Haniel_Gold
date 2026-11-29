import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import nodeCrypto from 'node:crypto';
import worker from '../src/index.js';

const bot = 'test-token-for-telegram-publish';
const requestKey = '123e4567-e89b-42d3-a456-426614174000';

function signedInitData(token) {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: 123456789, first_name: 'Owner' })
  });
  const check = [...params].sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([key, value]) => `${key}=${value}`).join('\n');
  const secret = nodeCrypto.createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', nodeCrypto.createHmac('sha256', secret).update(check).digest('hex'));
  return params.toString();
}

function mockDatabase() {
  const state = {
    publication: null,
    user: null,
    audits: [],
    revision: 0
  };
  const db = {
    prepare(sql) {
      let params = [];
      return {
        bind(...args) { params = args; return this; },
        async first() {
          if (sql.includes('FROM products p JOIN product_public_pricing')) {
            return { id: 15, name: 'دستبند دونه‌برفی', sku: 'HG-TEST-15', enabled: 1, profit_pct: '8', image_id: 9 };
          }
          if (sql.startsWith('SELECT * FROM gold_market_state')) {
            const now = Date.now();
            return { id: 1, blocked: 0, rate_rial_per_gram: 250000000, observed_at: now - 1000, valid_until: now + 600000 };
          }
          if (sql.startsWith('SELECT mime,image_blob FROM images')) {
            return { mime: 'image/jpeg', image_blob: new Uint8Array([255, 216, 255, 217]) };
          }
          if (sql.startsWith('SELECT * FROM telegram_publications WHERE request_key=')) {
            return state.publication;
          }
          return null;
        },
        async run() {
          if (sql.startsWith('INSERT INTO users')) {
            state.user = { telegram_id: params[0], display_name: params[1], role: 'owner' };
          } else if (sql.startsWith('INSERT INTO telegram_publications')) {
            state.publication = {
              request_key: params[0], product_id: params[1], channel_id: params[2],
              caption: params[3], status: 'sending', created_by: params[4]
            };
          } else if (sql.startsWith("UPDATE telegram_publications SET status='sent'")) {
            state.publication.status = 'sent';
            state.publication.message_id = params[0];
            state.publication.post_url = params[1];
          } else if (sql.startsWith('INSERT INTO audit')) {
            state.audits.push(params);
          } else if (sql.startsWith('UPDATE meta')) {
            state.revision += 1;
          }
          return { meta: { last_row_id: 1, changes: 1 } };
        }
      };
    },
    async batch(statements) {
      for (const statement of statements) await statement.run();
      return [];
    }
  };
  return { db, state };
}

test('owner can publish a product once and retries return the same Telegram message', async () => {
  const { db, state } = mockDatabase();
  const env = {
    DB: db,
    BOT_TOKEN: bot,
    OWNER_TELEGRAM_ID: '123456789',
    TELEGRAM_CHANNEL_ID: '@HanielGold',
    PRICE_APP_LINK: 'https://t.me/HanielGold_Manager_Bot/pricing'
  };
  const originalFetch = globalThis.fetch;
  let sendCount = 0;
  globalThis.fetch = async (url, options) => {
    sendCount += 1;
    assert.equal(url, `https://api.telegram.org/bot${bot}/sendPhoto`);
    assert.equal(options.body.get('chat_id'), '@HanielGold');
    return new Response(JSON.stringify({
      ok: true,
      result: { message_id: 125, chat: { username: 'HanielGold' } }
    }), { status: 200 });
  };
  try {
    const headers = { 'X-Telegram-Init-Data': signedInitData(bot) };
    const request = () => new Request('https://manager.example/api/telegram/publish', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        product_id: 15,
        caption: 'دستبند دونه‌برفی',
        request_key: requestKey
      })
    });
    const first = await worker.fetch(request(), env, {});
    assert.equal(first.status, 201, await first.text());
    const firstBody = await first.json();
    assert.equal(firstBody.message_id, 125);
    assert.equal(firstBody.post_url, 'https://t.me/HanielGold/125');
    assert.equal(state.publication.status, 'sent');

    const retry = await worker.fetch(request(), env, {});
    assert.equal(retry.status, 200);
    const retryBody = await retry.json();
    assert.equal(retryBody.duplicate, true);
    assert.equal(retryBody.message_id, 125);
    assert.equal(sendCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
