import { app, BrowserWindow, Menu } from 'electron';

export function setupMenu(win: BrowserWindow): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'پرونده',
      submenu: [
        {
          label: 'انتخاب پوشه پروژه محلی...',
          accelerator: 'CmdOrCtrl+O',
          click: () => {
            win.webContents.send('codeart:menu:select-workspace');
          },
        },
        { type: 'separator' },
        {
          label: process.platform === 'darwin' ? 'بستن پنجره' : 'خروج',
          role: process.platform === 'darwin' ? 'close' : 'quit',
        },
      ],
    },
    {
      label: 'ویرایش',
      submenu: [
        { label: 'واگرد', role: 'undo' },
        { label: 'ازنو', role: 'redo' },
        { type: 'separator' },
        { label: 'برش', role: 'cut' },
        { label: 'کپی', role: 'copy' },
        { label: 'چسباندن', role: 'paste' },
        { label: 'انتخاب همه', role: 'selectAll' },
      ],
    },
    {
      label: 'نمایش',
      submenu: [
        { label: 'بارگذاری مجدد', role: 'reload' },
        { label: 'بزرگ‌نمایی', role: 'zoomIn' },
        { label: 'کوچک‌نمایی', role: 'zoomOut' },
        { label: 'اندازه واقعی', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'تمام‌صفحه', role: 'togglefullscreen' },
        { label: 'ابزار توسعه‌دهنده', role: 'toggleDevTools' },
      ],
    },
    {
      label: 'حرکت',
      submenu: [
        {
          label: 'بازگشت',
          accelerator: 'CmdOrCtrl+[',
          click: () => {
            win?.webContents.navigationHistory.goBack();
          },
        },
        {
          label: 'جلو',
          accelerator: 'CmdOrCtrl+]',
          click: () => {
            win?.webContents.navigationHistory.goForward();
          },
        },
      ],
    },
    {
      label: 'راهنما',
      submenu: [
        {
          label: `درباره ${app.getName() || 'CodeArt'}`,
          click: () => {
            win.webContents.send('codeart:menu:about');
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
