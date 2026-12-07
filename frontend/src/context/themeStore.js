import { createContext, useContext } from 'react';

export const ThemeContext = createContext({
  theme: 'midnight',
  toggleTheme: () => {},
  setTheme: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}
