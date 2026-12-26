import { expect, it } from 'vitest';
import { addressProblem } from '@/core/ai';

it('인터넷으로 나가는 주소는 https만 받고, 내 컴퓨터와 집 안의 주소는 http도 받는다', () => {
  for (const ok of [
    'https://api.example.com/v1',
    'http://localhost:11434/v1',
    'http://127.0.0.1:1234/v1',
    'http://192.168.0.7:8000/v1',
    'http://10.0.0.2/v1',
    'http://172.20.1.1/v1',
    'http://mac.local:11434/v1',
  ])
    expect(addressProblem(ok), ok).toBeNull();
  for (const wrong of [
    '',
    'localhost:11434',
    'http://api.example.com/v1',
    'http://127.0.0.1.example.com/v1',
    'http://10.example.com/v1',
    'http://172.32.0.1/v1',
    'ftp://a.example',
    'https://id:pw@example.com/v1',
  ])
    expect(addressProblem(wrong), wrong).not.toBeNull();
});
