import { isAfter, isThisWeek, isThisYear, isToday, isYesterday, subDays } from 'date-fns';
import type { ChatHistoryEntry } from '~/lib/persistence';

type Bin = { category: string; items: ChatHistoryEntry[] };

export function binDates(_list: ChatHistoryEntry[]) {
  const list = _list.toSorted((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

  const binLookup: Record<string, Bin> = {};
  const bins: Array<Bin> = [];

  list.forEach((item) => {
    const category = dateCategory(new Date(item.timestamp));

    if (!(category in binLookup)) {
      const bin = {
        category,
        items: [item],
      };

      binLookup[category] = bin;

      bins.push(bin);
    } else {
      binLookup[category].items.push(item);
    }
  });

  return bins;
}

function dateCategory(date: Date) {
  if (isToday(date)) {
    return 'امروز';
  }

  if (isYesterday(date)) {
    return 'دیروز';
  }

  if (isThisWeek(date)) {
    return new Intl.DateTimeFormat('fa-IR', { weekday: 'long' }).format(date);
  }

  const thirtyDaysAgo = subDays(new Date(), 30);

  if (isAfter(date, thirtyDaysAgo)) {
    return '۳۰ روز اخیر';
  }

  if (isThisYear(date)) {
    return new Intl.DateTimeFormat('fa-IR', { month: 'long' }).format(date);
  }

  return new Intl.DateTimeFormat('fa-IR', { month: 'long', year: 'numeric' }).format(date);
}
