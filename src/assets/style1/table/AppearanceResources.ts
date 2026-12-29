import settings from '../../../data/TexasGamePersonalSettings.js';
import { resources, imageReady, selectDesk, selectDeck } from './resources.js';
/** Load only the selected full-size desk / alternate deck, retaining decoded images. */
export class AppearanceResources {
  static async desk(type: number, skinUrl?: string): Promise<string> {
    const url = skinUrl ?? resources.desks[String(type)] ?? resources.desk;
    selectDesk(url);
    await imageReady(url); return url;
  }
  static async cards(type: number, retain?: Parameters<typeof selectDeck>[1]): Promise<void> {
    const urls = selectDeck(type, retain);
    await Promise.all(urls.map(imageReady));
  }
  static async prepareSelected(): Promise<void> {
    await Promise.all([this.desk(settings.deskType), this.cards(settings.tableCardType)]);
  }
}
