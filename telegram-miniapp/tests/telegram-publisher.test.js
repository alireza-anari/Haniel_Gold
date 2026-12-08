import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  buildPriceAppUrl,
  normalizeTelegramCaption,
  sendTelegramPhoto,
  TelegramPublishError
} from '../src/telegram-publisher.js';

test('builds a compact Telegram Mini App URL for the exact product', () => {
  assert.equal(
    buildPriceAppUrl('https://t.me/HanielGold_Manager_Bot/pricing', 15),
    'https://t.me/HanielGold_Manager_Bot/pricing?startapp=product_15&mode=compact'
  );
});

test('rejects non-Telegram, query-bearing, and invalid product links', () => {
  assert.throws(() => buildPriceAppUrl('https://example.com/app', 15));
  assert.throws(() => buildPriceAppUrl('https://t.me/bot/app?x=1', 15));
  assert.throws(() => buildPriceAppUrl('https://t.me/bot/app', 0));
});

test('validates plain-text Telegram captions and the 1024-character limit', () => {
  assert.equal(normalizeTelegramCaption('  محصول هانی‌ال  '), 'محصول هانی‌ال');
  assert.throws(() => normalizeTelegramCaption('   '), /خالی/);
  assert.throws(() => normalizeTelegramCaption('x'.repeat(1025)), /۱۰۲۴/);
});

test('sends the product image with the price button and returns the published post link', async () => {
  let request;
  const result = await sendTelegramPhoto({
    botToken: 'test-token',
    channelId: '@HanielGold',
    caption: 'دستبند دونه‌برفی',
    photo: new Uint8Array([1, 2, 3]),
    mime: 'image/jpeg',
    productId: 15,
    priceAppLink: 'https://t.me/HanielGold_Manager_Bot/pricing',
    fetcher: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({
        ok: true,
        result: { message_id: 125, chat: { username: 'HanielGold' } }
      }), { status: 200 });
    }
  });
  assert.equal(request.url, 'https://api.telegram.org/bottest-token/sendPhoto');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.body.get('chat_id'), '@HanielGold');
  assert.equal(request.options.body.get('caption'), 'دستبند دونه‌برفی');
  assert.deepEqual(JSON.parse(request.options.body.get('reply_markup')), {
    inline_keyboard: [[{
      text: 'مشاهده قیمت',
      url: 'https://t.me/HanielGold_Manager_Bot/pricing?startapp=product_15&mode=compact'
    }]]
  });
  assert.equal(request.options.body.get('photo').type, 'image/jpeg');
  assert.equal(result.messageId, 125);
  assert.equal(result.postUrl, 'https://t.me/HanielGold/125');
});

test('marks network failures as uncertain and Telegram API rejections as retryable failures', async () => {
  await assert.rejects(
    () => sendTelegramPhoto({
      botToken: 'test-token', channelId: '@HanielGold', caption: 'محصول',
      photo: new Uint8Array([1]), mime: 'image/jpeg', productId: 15,
      priceAppLink: 'https://t.me/HanielGold_Manager_Bot/pricing',
      fetcher: async () => { throw new Error('network'); }
    }),
    error => error instanceof TelegramPublishError && error.uncertain === true
  );
  await assert.rejects(
    () => sendTelegramPhoto({
      botToken: 'test-token', channelId: '@HanielGold', caption: 'محصول',
      photo: new Uint8Array([1]), mime: 'image/jpeg', productId: 15,
      priceAppLink: 'https://t.me/HanielGold_Manager_Bot/pricing',
      fetcher: async () => new Response(JSON.stringify({
        ok: false, description: 'Bad Request: not enough rights'
      }), { status: 400 })
    }),
    error => error instanceof TelegramPublishError && error.code === 'TELEGRAM_REJECTED' && !error.uncertain
  );
});


test('preserves exact D1 BLOB byte arrays in the multipart image', async () => {
  const d1Bytes = [255, 216, 255, 224, 0, 16, 128, 13, 10, 255, 217];
  await sendTelegramPhoto({
    botToken: 'test-token', channelId: '@haniellgold', caption: 'محصول',
    photo: d1Bytes, mime: 'image/jpeg', productId: 13,
    priceAppLink: 'https://t.me/HanielGold_Manager_Bot/pricing',
    fetcher: async (_url, options) => {
      const file = options.body.get('photo');
      assert.equal(file.size, d1Bytes.length);
      assert.deepEqual(Array.from(new Uint8Array(await file.arrayBuffer())), d1Bytes);
      return Response.json({ ok: true, result: { message_id: 125 } });
    }
  });
});
