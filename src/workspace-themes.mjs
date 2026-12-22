export const workspaceThemes = [
  { id: 'mint', label: 'Mint' },
  { id: 'rose', label: 'Rose' },
  { id: 'sky', label: 'Sky' },
  { id: 'lavender', label: 'Lavender' },
  { id: 'sand', label: 'Sand' },
  { id: 'slate', label: 'Slate' },
];

export const isWorkspaceTheme = (id) => workspaceThemes.some((theme) => theme.id === id);
