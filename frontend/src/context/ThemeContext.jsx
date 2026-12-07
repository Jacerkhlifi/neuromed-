import { useEffect, useState } from 'react';
import { ThemeContext } from './themeStore';

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('neuromed_theme_v2');
    return saved === 'light' || saved === 'midnight' ? saved : 'midnight';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('neuromed_theme_v2', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'midnight' ? 'light' : 'midnight'));

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}
