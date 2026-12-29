import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { categoryLabels, dateLocales, languages, levelLabels, translations } from '../i18n/translations.js';

import { supabase } from '../lib/supabaseClient.js';
import { useRemoteRead } from '../hooks/useRemoteRead.js';
import { categories as defaultCategories } from '../data/courses.js';

const readCategories = () => supabase.from('course_categories').select('name,label_tg,label_en').order('name');
const STORAGE_KEY = 'ziyo_language';
const LanguageContext = createContext(null);

function getInitialLanguage() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (languages.includes(stored)) return stored;
  } catch {
    // Storage can be unavailable in private/restricted browser contexts.
  }
  return 'ru';
}

function resolve(dict, key) {
  return key.split('.').reduce((acc, part) => (acc == null ? acc : acc[part]), dict);
}

function interpolate(str, vars) {
  if (!vars) return str;
  return Object.entries(vars).reduce((acc, [name, value]) => acc.replaceAll(`{{${name}}}`, value), str);
}

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(getInitialLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = (next) => {
    if (!languages.includes(next)) return;
    try { localStorage.setItem(STORAGE_KEY, next); } catch {
      // The language switch should still work for the current session.
    }
    setLanguageState(next);
  };

  const directory = useRemoteRead(supabase && 'category-directory', readCategories);

  const value = useMemo(() => {
    const t = (key, vars) => {
      const value = resolve(translations[language], key) ?? resolve(translations.ru, key);
      if (value == null) return key;
      return typeof value === 'string' ? interpolate(value, vars) : value;
    };

    const rows = directory.data;
    const translateCategory = (category) => {
      const row = rows?.find((item) => item.name === category);
      if (row) return language === 'ru' ? row.name : row['label_' + language];
      return categoryLabels[category]?.[language] ?? category;
    };
    const translateLevel = (level) => levelLabels[level]?.[language] ?? level;

    return {
      language,
      setLanguage,
      t,
      translateCategory,
      categoryDirectory: { ...directory, categories: rows ? ['Все', ...rows.map((row) => row.name)] : defaultCategories },
      translateLevel,
      dateLocale: dateLocales[language],
    };
  }, [language, directory]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used within LanguageProvider');
  return context;
}
