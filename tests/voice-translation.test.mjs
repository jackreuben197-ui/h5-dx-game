import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import {
  normalizeViewerLang,
  parseAgoraVoiceSubtitle,
  shortLangTag,
} from '../.test-build/media/VoiceTranslationParser.js';

const enc = new TextEncoder();

test('normalizeViewerLang and shortLangTag map zh/en/pt locales', () => {
  assert.equal(normalizeViewerLang('cn'), 'zh-CN');
  assert.equal(normalizeViewerLang('zh'), 'zh-CN');
  assert.equal(normalizeViewerLang('en'), 'en-US');
  assert.equal(normalizeViewerLang('pt'), 'pt-BR');
  assert.equal(shortLangTag('pt-BR'), 'PT');
  assert.equal(shortLangTag('zh-CN'), 'ZH');
  assert.equal(shortLangTag('en-US'), 'EN');
});

test('parseAgoraVoiceSubtitle translates PT speaker for ZH viewer and ignores self', async () => {
  const payload = enc.encode(JSON.stringify({
    data_type: 'translate',
    uid: 2002,
    source_lang: 'pt-BR',
    text: 'Eu vou all-in',
    sentenceId: 42,
    isFinal: true,
    translations: {
      'zh-CN': '我全下了',
      'en-US': 'I am going all-in',
    },
  }));

  const zhResult = await parseAgoraVoiceSubtitle(payload, 1001, 'cn', 1700000000000);
  assert.ok(zhResult);
  assert.equal(zhResult.speakerUid, 2002);
  assert.equal(zhResult.sourceLang, 'pt-BR');
  assert.equal(zhResult.targetLang, 'zh-CN');
  assert.equal(zhResult.text, '我全下了');
  assert.equal(zhResult.originalText, 'Eu vou all-in');

  const selfResult = await parseAgoraVoiceSubtitle(payload, 2002, 'cn', 1700000000000);
  assert.equal(selfResult, null);
});

test('parseAgoraVoiceSubtitle supports gzipped transcript packets', async () => {
  const raw = JSON.stringify({
    transcript: {
      uid: '3003',
      language: 'en-US',
      sentenceId: 9,
      results: [{ text: 'Nice hand!', isFinal: true }],
    },
  });
  const gz = new Uint8Array(gzipSync(Buffer.from(raw, 'utf8')));
  const enResult = await parseAgoraVoiceSubtitle(gz, 1001, 'en', 1700000000000);
  assert.ok(enResult);
  assert.equal(enResult.speakerUid, 3003);
  assert.equal(enResult.text, 'Nice hand!');
  assert.equal(enResult.isFinal, true);
});

test('parseAgoraVoiceSubtitle parses Agora v1 enableJsonProtocol trans object and array', async () => {
  const objPayload = enc.encode(JSON.stringify({
    uid: 1841010500,
    time: 1753359518654,
    data_type: 'translate',
    source_lang: 'zh-CN',
    trans: {
      is_final: true,
      lang: 'en-US',
      texts: 'I am from China.',
    },
  }));
  const resObj = await parseAgoraVoiceSubtitle(objPayload, 1001, 'en', 1700000000000);
  assert.ok(resObj);
  assert.equal(resObj.speakerUid, 1841010500);
  assert.equal(resObj.text, 'I am from China.');
  assert.equal(resObj.targetLang, 'en-US');

  const arrPayload = enc.encode(JSON.stringify({
    uid: 1841010500,
    sentenceId: 77,
    data_type: 'translate',
    source_lang: 'zh-CN',
    trans: [
      { is_final: true, lang: 'en-US', texts: ['I am', 'from China.'] },
      { is_final: true, lang: 'pt-BR', texts: ['Eu sou da China.'] },
    ],
  }));
  const resArr = await parseAgoraVoiceSubtitle(arrPayload, 1001, 'pt', 1700000000000);
  assert.ok(resArr);
  assert.equal(resArr.text, 'Eu sou da China.');
  assert.equal(resArr.targetLang, 'pt-BR');
});
