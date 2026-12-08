export class TelegramPublishError extends Error {
  constructor(code, message, uncertain = false) {
    super(message);
    this.name = 'TelegramPublishError';
    this.code = code;
    this.uncertain = uncertain;
  }
}

export function buildPriceAppUrl(baseUrl, productId) {
  if (!Number.isSafeInteger(Number(productId)) || Number(productId) < 1) {
    throw new TypeError('شناسه محصول معتبر نیست.');
  }
  let base;
  try { base = new URL(String(baseUrl)); }
  catch { throw new TypeError('لینک Mini App معتبر نیست.'); }
  const parts = base.pathname.split('/').filter(Boolean);
  if (base.protocol !== 'https:' || base.hostname !== 't.me' ||
      parts.length !== 2 || base.search || base.hash) {
    throw new TypeError('لینک پایه باید از نوع https://t.me/<bot>/<mini-app> باشد.');
  }
  base.searchParams.set('startapp', `product_${Number(productId)}`);
  base.searchParams.set('mode', 'compact');
  return base.toString();
}

export function normalizeTelegramCaption(value) {
  const caption = String(value ?? '').normalize('NFC').replace(/\u0000/g, '').trim();
  if (!caption) throw new TypeError('متن کپشن خالی است.');
  if (caption.length > 1024) throw new TypeError('کپشن تلگرام نباید بیشتر از ۱۰۲۴ نویسه باشد.');
  return caption;
}

export async function sendTelegramPhoto({
  botToken, channelId, caption, photo, mime, productId, priceAppLink, fetcher = fetch
}) {
  if (!String(botToken ?? '').trim() || !String(channelId ?? '').trim()) {
    throw new TypeError('تنظیمات ربات یا کانال تلگرام کامل نیست.');
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
    throw new TypeError('فرمت تصویر محصول برای انتشار پشتیبانی نمی‌شود.');
  }
  const priceUrl = buildPriceAppUrl(priceAppLink, productId);
  const form = new FormData();
  form.set('chat_id', String(channelId).trim());
  form.set('caption', normalizeTelegramCaption(caption));
  form.set('reply_markup', JSON.stringify({
    inline_keyboard: [[{ text: 'مشاهده قیمت', url: priceUrl }]]
  }));
  const extension = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  // D1 reads BLOB columns as number[]; Blob would stringify a plain array.
  const photoBytes = Array.isArray(photo) ? Uint8Array.from(photo) : photo;
  form.set('photo', new Blob([photoBytes], { type: mime }), `haniel-product-${productId}.${extension}`);

  let response;
  try {
    response = await fetcher(`https://api.telegram.org/bot${String(botToken).trim()}/sendPhoto`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    throw new TelegramPublishError(
      'NETWORK_UNKNOWN',
      'ارتباط هنگام ارسال قطع شد و نتیجه انتشار مشخص نیست؛ پیش از تلاش دوباره کانال را بررسی کن.',
      true
    );
  }

  let payload;
  try { payload = await response.json(); }
  catch {
    throw new TelegramPublishError(
      'RESPONSE_UNKNOWN',
      'پاسخ تلگرام کامل دریافت نشد؛ پیش از تلاش دوباره کانال را بررسی کن.',
      true
    );
  }

  if (!response.ok || payload?.ok !== true) {
    const description = String(payload?.description || '').slice(0, 240);
    throw new TelegramPublishError(
      'TELEGRAM_REJECTED',
      description ? `تلگرام انتشار را نپذیرفت: ${description}` : 'تلگرام درخواست انتشار را نپذیرفت.',
      false
    );
  }

  const messageId = payload?.result?.message_id;
  if (!Number.isSafeInteger(messageId) || messageId < 1) {
    throw new TelegramPublishError(
      'RESPONSE_UNKNOWN',
      'تلگرام پاسخ موفق داد اما شناسه پیام قابل تأیید نیست؛ کانال را بررسی کن.',
      true
    );
  }
  const username = payload?.result?.chat?.username;
  const postUrl = typeof username === 'string' && /^[A-Za-z0-9_]{5,32}$/.test(username)
    ? `https://t.me/${username}/${messageId}`
    : null;
  return { messageId, postUrl, priceUrl };
}
