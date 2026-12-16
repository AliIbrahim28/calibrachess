import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icons';

export interface SideTabDefinition {
  id: string;
  label: string;
  icon: IconName;
  badge?: string | number | null;
  render: () => ReactNode;
}

interface SidePanelProps {
  tabs: SideTabDefinition[];
  activeTabId: string;
  onSelectTab: (id: string) => void;
}

export function SidePanel({ tabs, activeTabId, onSelectTab }: SidePanelProps) {
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  return (
    <section className="side-tabs-panel" aria-label="Coach and Settings">
      <div className="tab-bar" role="tablist" aria-label="Side panel tabs">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab?.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`side-tabpanel-${tab.id}`}
              id={`side-tab-${tab.id}`}
              className={`tab-bar__btn ${
                isActive ? 'tab-bar__btn--active' : ''
              }`}
              onClick={() => onSelectTab(tab.id)}
            >
              <Icon name={tab.icon} size={14} />
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge !== null && (
                <span
                  className={`tab-bar__badge ${
                    typeof tab.badge === 'number' ? 'tab-bar__badge--count' : ''
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab && (
        <div
          id={`side-tabpanel-${activeTab.id}`}
          role="tabpanel"
          aria-labelledby={`side-tab-${activeTab.id}`}
          className="side-tabs-panel__body"
        >
          {activeTab.render()}
        </div>
      )}
    </section>
  );
}
