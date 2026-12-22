declare module 'lunar-javascript' {
  export class Lunar {
    getMonthInChinese(): string;
    getDayInChinese(): string;
  }

  export class Solar {
    static fromDate(date: Date): Solar;
    getLunar(): Lunar;
  }
}
