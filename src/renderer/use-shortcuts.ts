import { useEffect, useEffectEvent, useRef } from 'react';

/**
 * 화면 어디서나 되는 단축키. 한글을 켜 두면 글자가 달라져서 글자 대신 자판의 자리(code)로 본다.
 * ⌘(윈도우는 Ctrl)과 함께 누르는 것은 앞에 Mod+를, Shift와 함께 누르는 것은 Shift+를 붙인다. Option은 Alt+다. 예: Mod+Shift+KeyZ
 * 글을 쓰고 있거나, Tab으로 고른 버튼을 스페이스로 누를 때는 나서지 않는다.
 * 마우스로 누른 버튼에도 초점이 남는데, 그때 스페이스를 누르는 사람은 재생을 멈추려는 것이다.
 */
export function useShortcuts(keys: Record<string, () => void>) {
  const choseWithTab = useRef(false);
  const press = useEffectEvent((event: KeyboardEvent) => {
    if (event.code === 'Tab') choseWithTab.current = true;
    const run = keys[nameOf(event)];
    // 손잡이처럼 초점을 받은 것이 이미 쓴 키는 넘긴다.
    if (!run || event.defaultPrevented) return;
    const on = event.target as Element;
    const isArrow = event.code.startsWith('Arrow');
    if (on.matches(TYPED)) return;
    if (isArrow && on.matches('[type=range]')) return;
    if (event.code === 'Space' && choseWithTab.current && on.matches(PRESSED)) return;
    event.preventDefault();
    // 누르고 있으면 화살표만 되풀이한다.
    if (!event.repeat || isArrow) run();
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => press(event);
    const onPointer = () => (choseWithTab.current = false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, []);
}

/** 글자나 값을 자판으로 넣는 곳 */
const TYPED = 'input:not([type=range], [type=checkbox], [type=color]), textarea, select, video';
/** 스페이스로 누르는 것 */
const PRESSED = 'button, [type=checkbox], [type=color]';

const nameOf = ({ metaKey, ctrlKey, altKey, shiftKey, code }: KeyboardEvent) =>
  [(metaKey || ctrlKey) && 'Mod', altKey && 'Alt', shiftKey && 'Shift', code]
    .filter(Boolean)
    .join('+');
