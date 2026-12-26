import { Activity, type KeyboardEvent, type ReactNode } from 'react';

interface Tab<Name> {
  name: Name;
  label: string;
  panel: ReactNode;
}

interface Props<Name> {
  /** 무엇을 고르는 탭인지. 읽어 줄 때 쓴다 */
  label: string;
  tabs: Tab<Name>[];
  shown: Name;
  onShow: (name: Name) => void;
}

const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

/** 탭 여러 개와 고른 탭의 내용. 가린 탭은 숨겨만 두어서, 돌아오면 보던 곳과 적던 글이 그대로 있다. */
export function Tabs<Name extends string>({ label, tabs, shown, onShow }: Props<Name>) {
  const move = (event: KeyboardEvent) => {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const at = tabs.findIndex(({ name }) => name === shown);
    const { name } = tabs[(at + step + tabs.length) % tabs.length]!;
    onShow(name);
    document.getElementById(`tab-${name}`)?.focus();
  };
  return (
    <>
      <div role="tablist" className="tabs" aria-label={label} onKeyDown={move}>
        {tabs.map((tab) => (
          <button
            key={tab.name}
            type="button"
            role="tab"
            id={`tab-${tab.name}`}
            aria-controls={`panel-${tab.name}`}
            aria-selected={tab.name === shown}
            tabIndex={tab.name === shown ? 0 : -1}
            className="number"
            onClick={() => onShow(tab.name)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map(({ name, panel }) => (
        <Activity key={name} mode={name === shown ? 'visible' : 'hidden'}>
          <div
            role="tabpanel"
            id={`panel-${name}`}
            aria-labelledby={`tab-${name}`}
            className={`panel ${name}`}
          >
            {panel}
          </div>
        </Activity>
      ))}
    </>
  );
}
