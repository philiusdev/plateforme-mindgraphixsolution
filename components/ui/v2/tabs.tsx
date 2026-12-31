"use client";

import React, { useState, useRef, useEffect, useId, useCallback } from "react";
import styles from "./tabs.module.css";

export interface TabsProps {
  valeur: string;
  surChangement: (valeur: string) => void;
  children: React.ReactNode;
  className?: string;
  orientation?: "horizontal" | "vertical";
}

interface TabsContextValue {
  valeur: string;
  surChangement: (valeur: string) => void;
  orientation: "horizontal" | "vertical";
  registerTab: (valeur: string, element: HTMLButtonElement | null) => void;
  unregisterTab: (valeur: string) => void;
}

const TabsContext = React.createContext<TabsContextValue | null>(null);

function useTabsContext() {
  const context = React.useContext(TabsContext);
  if (!context) {
    throw new Error("Les composants Tab, TabList, TabPanels, TabPanel doivent être utilisés à l'intérieur d'un composant Tabs");
  }
  return context;
}

export function Tabs({ valeur, surChangement, children, className, orientation = "horizontal" }: TabsProps) {
  const tabsRef = useRef<Map<string, HTMLButtonElement>>(new Map());

  const registerTab = useCallback((val: string, element: HTMLButtonElement | null) => {
    if (element) {
      tabsRef.current.set(val, element);
    } else {
      tabsRef.current.delete(val);
    }
  }, []);

  const unregisterTab = useCallback((val: string) => {
    tabsRef.current.delete(val);
  }, []);

  const handleKeyDown = useCallback((event: React.KeyboardEvent) => {
    const tabs = Array.from(tabsRef.current.keys());
    const currentIndex = tabs.indexOf(valeur);
    if (currentIndex === -1) return;

    let nextIndex = currentIndex;
    const isVertical = orientation === "vertical";
    const isRTL = false; // Could be detected from dir attribute

    if ((event.key === "ArrowRight" && !isVertical && !isRTL) || (event.key === "ArrowLeft" && !isVertical && isRTL) || (event.key === "ArrowDown" && isVertical)) {
      event.preventDefault();
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if ((event.key === "ArrowLeft" && !isVertical && !isRTL) || (event.key === "ArrowRight" && !isVertical && isRTL) || (event.key === "ArrowUp" && isVertical)) {
      event.preventDefault();
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      event.preventDefault();
      nextIndex = 0;
    } else if (event.key === "End") {
      event.preventDefault();
      nextIndex = tabs.length - 1;
    }

    if (nextIndex !== currentIndex) {
      const nextValue = tabs[nextIndex];
      surChangement(nextValue);
      tabsRef.current.get(nextValue)?.focus();
    }
  }, [valeur, surChangement, orientation]);

  const contextValue: TabsContextValue = {
    valeur,
    surChangement,
    orientation,
    registerTab,
    unregisterTab,
  };

  return (
    <TabsContext.Provider value={contextValue}>
      <div
        className={`${styles.tabs}${className ? ` ${className}` : ""}`}
        role="tablist"
        aria-orientation={orientation}
        onKeyDown={handleKeyDown}
      >
        {children}
      </div>
    </TabsContext.Provider>
  );
}

export interface TabListProps {
  children: React.ReactNode;
  className?: string;
  "aria-label"?: string;
}

export function TabList({ children, className, "aria-label": ariaLabel }: TabListProps) {
  return (
    <div
      className={`${styles.tabList}${className ? ` ${className}` : ""}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      {children}
    </div>
  );
}

export interface TabProps {
  valeur: string;
  children: React.ReactNode;
  disabled?: boolean;
  className?: string;
  icon?: React.ReactNode;
  count?: number | string;
}

export function Tab({ valeur, children, disabled = false, className, icon, count }: TabProps) {
  const { valeur: activeValue, surChangement, orientation, registerTab, unregisterTab } = useTabsContext();
  const tabRef = useRef<HTMLButtonElement>(null);
  const isSelected = activeValue === valeur;

  useEffect(() => {
    registerTab(valeur, tabRef.current);
    return () => unregisterTab(valeur);
  }, [valeur, registerTab, unregisterTab]);

  const handleClick = () => {
    if (!disabled) {
      surChangement(valeur);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!disabled) {
        surChangement(valeur);
      }
    }
  };

  return (
    <button
      ref={tabRef}
      role="tab"
      id={`tab-${valeur}`}
      aria-selected={isSelected}
      aria-disabled={disabled}
      aria-controls={`panel-${valeur}`}
      tabIndex={isSelected ? 0 : -1}
      disabled={disabled}
      className={`${styles.tab}${isSelected ? ` ${styles.selected}` : ""}${disabled ? ` ${styles.disabled}` : ""}${className ? ` ${className}` : ""}`}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {icon && <span className={styles.tabIcon} aria-hidden="true">{icon}</span>}
      <span className={styles.tabLabel}>{children}</span>
      {count !== undefined && count !== null && (
        <span className={styles.tabCount}>{count}</span>
      )}
    </button>
  );
}

export interface TabPanelsProps {
  children: React.ReactNode;
  className?: string;
}

export function TabPanels({ children, className }: TabPanelsProps) {
  return <div className={`${styles.tabPanels}${className ? ` ${className}` : ""}`}>{children}</div>;
}

export interface TabPanelProps {
  valeur: string;
  children: React.ReactNode;
  className?: string;
}

export function TabPanel({ valeur, children, className }: TabPanelProps) {
  const { valeur: activeValue } = useTabsContext();
  const isSelected = activeValue === valeur;
  const panelRef = useRef<HTMLDivElement>(null);

  // Focus management when panel becomes active
  useEffect(() => {
    if (isSelected && panelRef.current) {
      // Small delay to allow layout to settle
      setTimeout(() => {
        panelRef.current?.focus();
      }, 0);
    }
  }, [isSelected]);

  return (
    <div
      ref={panelRef}
      role="tabpanel"
      id={`panel-${valeur}`}
      aria-labelledby={`tab-${valeur}`}
      hidden={!isSelected}
      tabIndex={isSelected ? 0 : -1}
      className={`${styles.tabPanel}${isSelected ? ` ${styles.visible}` : ""}${className ? ` ${className}` : ""}`}
    >
      {isSelected && children}
    </div>
  );
}

