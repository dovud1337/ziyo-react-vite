import { useLanguage } from '../context/LanguageContext.jsx';

export function useCategories() {
  return useLanguage().categoryDirectory;
}
