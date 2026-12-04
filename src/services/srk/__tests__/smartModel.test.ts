import {classifyMessage} from '../smartModel';

describe('SRK smart model classifier', () => {
  it('routes greetings and short facts to the fast model', () => {
    expect(classifyMessage('hi', false, false)).toBe('fast');
    expect(classifyMessage('capital of France?', false, false)).toBe('fast');
  });
  it('routes clinical / reasoning questions to the smart model', () => {
    expect(
      classifyMessage('management of obstructive jaundice', false, false),
    ).toBe('smart');
    expect(classifyMessage('explain Murphy sign', false, false)).toBe('smart');
  });
  it('routes Pal chats and long messages to the smart model', () => {
    expect(classifyMessage('start', false, true)).toBe('smart');
    expect(classifyMessage('word '.repeat(30), false, false)).toBe('smart');
  });
  it('routes photos to a vision model', () => {
    expect(classifyMessage('what is this', true, false)).toBe('vision');
  });
});
