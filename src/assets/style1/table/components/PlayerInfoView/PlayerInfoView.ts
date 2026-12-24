import { partnerMode } from '../../../../../host/PartnerMode.js';
import { resourceURL } from '../../ResourcePath.js';
import config from './config.json';
import type { Player } from '../../../../../core/types.js';
import type { PlayerProfile } from '../../../../../core/PlayerProfile.js';
import type { RoomRecords } from '../../../../../core/RoomRecords.js';
import type { RoomEmojis } from '../../../../../core/RoomEmojis.js';
import { TexasGameRoomDataEmoji } from '../../../../../data/TexasGameRoomDataEmoji.js';
import type { TableUiConfig } from '../../../../../ui/TableUiConfig.js';
import { GameplayChatPropType } from '../../../../../logic/GameplayChatPropType.js';
import { EmojiPropRules } from '../../../../../logic/EmojiPropRules.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { StringHelper } from '../../../../../logic/StringHelper.js';
import { playerProfileMetrics } from '../../../../../logic/PlayerProfileStats.js';
import { SpriteAtlas } from '../../SpriteAtlas.js';
import { element } from '../../dom.js';
import { RecordDialogView } from '../RecordDialogView/RecordDialogView.js';
import type { TableConfirmDialog } from '../TableConfirmDialog/TableConfirmDialog.js';

const t = (key: string, fallback: string) => i18nMgr.Get(key, [], fallback);
const props = [
  ['kiss_Button',602,'亲吻','💋'],['money_Button',609,'撒钱','💸'],['boxing_Button',608,'拳击','🥊'],
  ['touch_Button',605,'摸头','👋'],['tomato_Button',600,'番茄','🍅'],['fish_Button',610,'鱼头','🐟'],
  ['baseball_Button',611,'棒球','⚾'],['good_Button',603,'点赞','👍'],['cheers_Button',604,'干杯','🍻'],
  ['chicken_Button',607,'抓鸡','🐔'],['flower_Button',601,'花环','🌺'],['shark_Button',606,'鲨鱼','🦈'],
] as const;

/** Seat avatar -> CC PlayerInfo's read-only header, Data and All-in pages. */
export class PlayerInfoView {
  private offPartner = partnerMode.subscribe(() => { if (!this.root.hidden) this.render(); });
  readonly dialog = new RecordDialogView(() => t('MX_PlayerStats', '玩家资料'), () => this.close());
  readonly root = this.dialog.root;
  private readonly resourceStyle=this.root.style.setProperty('--mx-profile-gift-background',`url("${resourceURL(config.paths.giftBackground)}")`);
  private player?: Player;
  private profile?: PlayerProfile | null;
  private tab: 'data' | 'allin' | 'gift' = 'data';
  private generation = 0;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private propTimer?: ReturnType<typeof setTimeout>;
  private offThrowState?: () => void;
  private muted = false;
  private balance?: number;
  private offBalance?:()=>void;
  private balanceRevision=0;
  private busy = false;
  get currentSeat(): number { return this.root.hidden ? 0 : this.player?.seat ?? 0; }
  get currentUserRID(): number | undefined { return this.player?.userRid; }

  constructor(private records?: RoomRecords, private emojis?: RoomEmojis, private onRemark?: (userRID: number, remark: string, nickname: string) => void, private confirmDialog?: TableConfirmDialog, private propIcons?: TableUiConfig['profilePropIcons'], private propOrder?: TableUiConfig['profileProps']) {
    this.root.classList.add('mx-player-profile-overlay');
    this.dialog.panel.setAttribute('aria-label', t('MX_PlayerStats', '玩家资料'));
    i18nMgr.register(this);
  }

  async open(player: Player): Promise<void> {
    clearTimeout(this.refreshTimer);
    clearTimeout(this.propTimer);
    this.offThrowState?.();
    this.offThrowState = this.emojis?.data.on(TexasGameRoomDataEmoji.THROW_STATE_CHANGE, () => this.syncPropButtons());
    const generation = ++this.generation;
    this.busy = false;
    this.dialog.header.querySelector('.mx-player-profile-header')?.remove();
    this.dialog.status.textContent = '';
    this.player = player;
    this.root.dataset.game = this.records?.target.matchID || this.records?.data.mtt ? 'mtt' : 'cash';
    this.profile = this.records?.peekPlayerProfile?.(player.userRid ?? 0);
    this.tab = 'data';
    this.muted = false; this.balance = undefined;
    this.offBalance?.();
    this.offBalance=this.records?.subscribeDiamondBalance?.(value=>{
      if (generation !== this.generation) return;
      this.balanceRevision++;this.balance=value;this.renderBalance();
    });
    const balanceRevision=this.balanceRevision;
    this.dialog.show(true);
    this.render();
    if (!this.records || !Number.isSafeInteger(player.userRid) || (player.userRid ?? 0) <= 0) return;
    if (this.profile === undefined) this.dialog.status.textContent = t('MX_Loading', '加载中…');
    try {
      const profile = await this.records.playerProfile(player.userRid!);
      if (generation !== this.generation) return;
      this.profile = profile;
      if (profile?.basic?.remark_name !== undefined) this.onRemark?.(player.userRid!, profile.basic.remark_name, profile.basic.nick_name || player.name);
      this.dialog.status.textContent = profile ? '' : t('MX_NoData', '暂无数据');
      this.renderHeader(player);
      this.refreshStats();
      if (!partnerMode.isHidden('diamond') && !this.records.config.global.isChannelDiamondFreeMode) {
        void this.records.diamondBalance().then(value => {
          if (generation !== this.generation || balanceRevision !== this.balanceRevision) return;
          this.balance = value;
          this.renderBalance();
        }).catch(() => undefined);
      }
      if (this.canManage()) void this.records.playerMuted(player.userRid!).then(value => {
        if (generation !== this.generation) return;
        this.muted = value;
        this.refreshToggles();
      }).catch(() => undefined);
      if (this.canUseProps()) void this.emojis?.refresh().then(() => {
        if (generation === this.generation) this.renderProps();
      }).catch(() => undefined);
    } catch (error) {
      if (generation === this.generation)
        this.dialog.status.textContent = error instanceof Error ? error.message : String(error);
    }
    this.scheduleStatsRefresh(generation, player.userRid!);
  }

  private scheduleStatsRefresh(generation: number, rid: number): void {
    if (generation !== this.generation || !this.records) return;
    this.refreshTimer = setTimeout(async () => {
      try {
        if (!document.hidden && this.tab !== 'gift') {
          const profile = await this.records!.playerProfile(rid);
          if (generation !== this.generation) return;
          this.profile = profile;
          this.dialog.status.textContent = profile?.stats ? '' : t('MX_NoData', '暂无数据');
          this.refreshStats();
        }
      } catch (error) {
        if (generation === this.generation) this.dialog.status.textContent = String(error);
      } finally {
        this.scheduleStatsRefresh(generation, rid);
      }
    }, 10000);

  }

  private isOther(): boolean { return !!this.records && !!this.player?.userRid && this.player.userRid !== this.records.userRID; }
  private seated(): boolean { return !!this.records?.data.snapshot?.playersList.some(p => p.userRid === this.records?.userRID && p.seatId > 0); }
  private canUseProps(): boolean { return this.isOther() && this.seated() && !!this.emojis?.seatForUser(this.player!.userRid!); }
  private canGift(): boolean { return this.isOther() && this.seated() && !partnerMode.isHidden('diamond') && !this.records!.config.global.isChannelDiamondFreeMode; }
  private canManage(): boolean { return this.isOther() && !!this.records?.data.record?.roomAdmin?.isAdmin; }
  private async run(action: () => Promise<void>, done?: () => void): Promise<void> {
    if (this.busy) return;
    const generation = this.generation;
    this.busy = true; this.dialog.status.textContent = '';
    this.setGiftButtonsDisabled(true);
    try { await action(); if(generation === this.generation) done?.(); }
    catch (error) { if(generation === this.generation) this.dialog.status.textContent = error instanceof Error ? error.message : String(error); }
    finally {
      if (generation === this.generation) {
        this.busy = false;
        this.setGiftButtonsDisabled(false);
      }
    }
  }
  private setGiftButtonsDisabled(disabled: boolean): void {
    // Do not retain a detached grid across the network request.
    this.dialog.panel.querySelectorAll<HTMLButtonElement>('.mx-player-profile-gift-grid button')
      .forEach(button => button.disabled = disabled);
  }
  private confirm(message: () => string, action: () => void): void {
    this.confirmDialog?.open({
      owner: 'player-admin', message,
      cancel: () => t('MX_Cancel','取消'),
      commit: () => t('MX_Confirm','确定'),
      onCancel: () => {}, onCommit: action,
    });
  }

  private renderHeader(player: Player): void {
    const basic = this.profile?.basic;
    const avatar = basic?.avatar || player.avatar;
    const header = this.dialog.header;
    let identity = header.querySelector<HTMLElement>('.mx-player-profile-header');
    if (!identity) {
      identity = element('div', 'mx-player-profile-header');
      const avatarFrame = element('div', 'mx-player-profile-avatar-frame');
      const fallback = element('div', 'mx-player-profile-avatar-fallback');
      SpriteAtlas.paint(fallback, player.seat % 2 ? config.paths.avatar : config.paths.avatarAlt);
      const photo = element('img', 'mx-player-profile-avatar');
      photo.alt = '';
      photo.onerror = () => { photo.hidden = true; };
      avatarFrame.append(fallback, photo);
      identity.append(avatarFrame);
      header.append(identity);
    }
    const photo = identity.querySelector('img')!;
    if (avatar && photo.getAttribute('src') !== avatar) {
      photo.hidden = false;
      photo.src = avatar;
    } else if (!avatar) {
      photo.hidden = true;
      photo.removeAttribute('src');
    }
    // A late profile response must not discard a remark being typed.
    if (identity.querySelector('.mx-player-profile-remark-input')) return;
    identity.querySelector('.mx-player-profile-details')?.remove();
    const details = element('div', 'mx-player-profile-details');
    const name = element('div', 'mx-player-profile-name', StringHelper.LengthNick(basic?.nick_name || player.name, 16));
    const sex = basic?.sex ?? player.sex;
    if (sex === 1 || sex === 2) {
      const symbol = element('span', 'mx-player-profile-sex', sex === 1 ? '♀' : '♂');
      symbol.setAttribute('aria-label', sex === 1 ? t('MX_Female', '女') : t('MX_Male', '男'));
      name.append(symbol);
    }
    const id = element('div', 'mx-player-profile-id');
    id.append(element('span', 'mx-player-profile-id-label', 'ID'), element('span', '', String(basic?.random_num || player.userRid || '—')));
    details.append(name, id);
    if (this.isOther()) {
      const remark = element('button', 'mx-player-profile-remark', `${t('UIUserRemarks_7S612w03','备注')}: ${basic?.remark_name || t('MX_AddRemark','添加备注名')} ✎`);
      remark.type = 'button';
      remark.onclick = () => {
        const input = element('input', 'mx-player-profile-remark-input') as HTMLInputElement;
        input.value = basic?.remark_name || ''; input.maxLength = 40; input.setAttribute('aria-label', t('UIUserRemarks_7S612w03','备注'));
        remark.replaceWith(input); input.focus(); input.select();
        const finish = () => {
          // Removing the focused editor also fires blur in Chrome.
          input.onblur = null;
          input.replaceWith(remark);
          this.renderHeader(player);
        };
        const save = () => {
          const value = input.value.trim();
          if (value === (basic?.remark_name || '')) {finish(); return;}
          void this.run(() => this.records!.savePlayerRemark(player.userRid!, value), () => {
            if (this.profile?.basic) this.profile.basic.remark_name = value;
            this.onRemark?.(player.userRid!, value, this.profile?.basic?.nick_name || player.name);
            finish();
          });
        };
        input.onkeydown = event => {if (event.key === 'Enter') save(); if (event.key === 'Escape') finish();};
        input.onblur = save;
      };
      details.append(remark);
    }
    identity.append(details);
  }

  private render(): void {
    if (!this.player || this.root.hidden) return;
    this.renderHeader(this.player);
    const tabs = this.dialog.footer;
    tabs.replaceChildren();
    const tabItems: Array<['data' | 'allin' | 'gift', string]> = [['data', t('MX_PlayerData', '数据')], ['allin', t('MX_PlayerAllIn', 'All-in')]];
    if (this.canGift()) tabItems.push(['gift', t('MX_GiftDiamonds','赠送钻石')]);
    for (const [key, label] of tabItems) {
      const button = element('button', '', label);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(this.tab === key));
      button.onclick = () => { this.tab = key; this.renderBody(); this.renderTabs(); };
      tabs.append(button);
    }
    this.renderBody();
    this.renderActions();
    this.renderBalance();
  }

  private renderTabs(): void {
    [...this.dialog.footer.querySelectorAll('button')].forEach(button => button.setAttribute('aria-pressed', String(button.textContent === (this.tab === 'data' ? t('MX_PlayerData','数据') : this.tab === 'allin' ? t('MX_PlayerAllIn','All-in') : t('MX_GiftDiamonds','赠送钻石')))));
  }

  private refreshStats(): void {
    if (this.tab !== 'gift') this.renderBody();
  }

  private renderBody(): void {
    const body = this.dialog.body;
    const stats = this.profile?.stats;
    if (this.tab === 'gift') {
      if (!this.canGift()) {this.tab = 'data'; this.renderBody(); return;}
      const gift = element('div','mx-player-profile-gift');
      const choices = element('div','mx-player-profile-gift-grid');
      for (const amount of [10,50,100,200,500,1000]) {
        const button = element('button','mx-player-profile-gift-choice'); button.type = 'button';
        const icon=element('span','mx-player-profile-gift-icon');SpriteAtlas.paint(icon,config.paths.giftDiamond);
        button.append(icon,element('span','mx-player-profile-gift-amount',String(amount)));
        button.onclick = () => void this.run(() => this.records!.giftDiamonds(this.player!.userRid!,amount), () => this.close());
        choices.append(button);
      }
      gift.append(choices); body.replaceChildren(gift); return;
    }
    if (this.tab === 'data') {
      const metrics = playerProfileMetrics(stats, {
        minutes: `{0} ${t('UIClubData_Text_time', '分钟')}`,
        hours: `{0} ${t('UITimeHourTip', '小时')}`,
      });
      const podium = stats?.mtt_room_data;
      const isMtt = this.root.dataset.game === 'mtt';
      const values: Array<[string, string]> = isMtt ? [
        [t('UIData_YGvXd5iXr_006','冠军'), podium ? String(podium.frist_times ?? 0) : '—'],
        [t('UIData_YGvXd5iXr_007','亚军'), podium ? String(podium.second_times ?? 0) : '—'],
        [t('UIData_YGvXd5iXr_008','季军'), podium ? String(podium.third_times ?? 0) : '—'],
        [t('UIData_YGvXd5iXr_005','参赛次数'), podium ? String(podium.play_times ?? 0) : '—'],
        [t('UITexasInfo_wincount','获奖次数'), podium ? String(podium.win_times ?? 0) : '—'],
      ] : [
        [t('UITexasInfo_games', '总局数'), metrics.totalGames],
        [t('UITexasInfo_allhands', '总手数'), metrics.totalHands],
        [t('UIPlayerInfo_TotalDuration', t('MX_TotalDuration', '总时长')), metrics.totalDuration],
        [t('UIPlayerInfo_LongVpipRate', t('MX_LongVpipRate', '长牌入池率')), metrics.longVpip],
        [t('UIPlayerInfo_ShortVpipRate', t('MX_ShortVpipRate', '短牌入池率')), metrics.shortVpip],
        [t('UITexasInfo_flop', '翻前加注率'), metrics.preflopRaise],
        ['AF', metrics.aggressionFactor],
        [t('UITexasInfo_poolwin', '入池胜率'), metrics.wins],
        [t('UIPlayerInfo_TablePoolRate', '本桌入池率'), metrics.tableVpip],
        [t('UIPlayerInfo_FoldRate', t('MX_FoldRate', '弃牌率')), metrics.fold],
        [t('adaptation10317', '摊牌率'), metrics.showdown],
        [t('UIClub_Text39', '摊牌胜率'), metrics.showdownWin],
      ];
      let grid = body.querySelector<HTMLElement>('.mx-player-profile-grid');
      if (!grid || grid.childElementCount !== values.length) {
        grid = element('div', 'mx-player-profile-grid');
        for (const [label, value] of values) {
          const item = element('div', 'mx-player-profile-stat');
          const name = element('span', '', label), number = element('strong', '', value);
          item.append(...(isMtt ? [name, number] : [number, name]));
          grid.append(item);
        }
        body.replaceChildren(grid,element('p','mx-player-profile-period',()=>t('MX_PlayerStatsPeriod','仅展示近60天数据')));
      } else {
        for (const [index, [label, value]] of values.entries()) {
          const item = grid.children[index]!;
          const name = item.querySelector('span')!, number = item.querySelector('strong')!;
          if (name.textContent !== label) name.textContent = label;
          if (number.textContent !== value) number.textContent = value;
        }
      }
      return;
    }
    const allin = stats?.allin_data;
    const values: Array<[string, number | undefined, number | undefined]> = [
      [t('LabelPositive', 'Positive'), allin?.active_count, allin?.active_profit_count],
      [t('LabelPassive', 'Passive'), allin?.passive_count, allin?.passive_profit_count],
      [t('LabelBehind', 'Behind'), allin?.behind_count, allin?.behind_profit_count],
      [t('LabelLeading', 'Leading'), allin?.ahead_count, allin?.ahead_profit_count],
    ];
    const chart = element('div', 'mx-player-profile-chart');
    const rates: number[] = [];
    for (const [label, count, profit] of values) {
      const rate = count && count > 0 ? (profit || 0) / count : 0;
      rates.push(rate);
      const pct = allin ? `${Math.trunc(rate * 100)}%` : '—';
      const item = element('div', `mx-player-profile-chart-label mx-player-profile-chart-label-${rates.length}`);
      item.append(element('span', '', label), element('strong', '', pct));
      chart.append(item);
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('mx-player-profile-radar');
    svg.setAttribute('viewBox', `0 0 ${config.layout.radarSize} ${config.layout.radarSize}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', t('MX_PlayerAllIn', 'All-in'));
    const center=config.layout.radarCenter,extent=config.layout.radarRadius;
    const polygon = (points: string, className: string) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      node.setAttribute('points', points);
      node.setAttribute('class', className);
      svg.append(node);
    };
    for (const radius of config.layout.radarSteps) polygon(`${center},${center-radius} ${center+radius},${center} ${center},${center+radius} ${center-radius},${center}`, 'mx-player-profile-radar-grid');
    polygon(`${center},${center-extent} ${center+extent},${center} ${center},${center+extent} ${center-extent},${center}`, 'mx-player-profile-radar-axis');
    // CC uses active, behind, ahead, passive around the four compass points.
    const [active = 0, passive = 0, behind = 0, ahead = 0] = rates.map(rate => Math.max(0, Math.min(1, rate)));
    polygon(`${center},${center-extent*active} ${center+extent*behind},${center} ${center},${center+extent*ahead} ${center-extent*passive},${center}`, 'mx-player-profile-radar-value');
    chart.prepend(svg);
    body.replaceChildren(chart);
  }

  private renderBalance(): void {
    let balance = this.dialog.panel.querySelector<HTMLElement>('.mx-player-profile-balance');
    if (this.root.hidden || partnerMode.isHidden('diamond') || this.records?.config.global.isChannelDiamondFreeMode) {
      balance?.remove();
      return;
    }
    if (!balance) {
      balance = element('div','mx-player-profile-balance');
      const icon = element('span','mx-player-profile-balance-icon');
      SpriteAtlas.paint(icon,config.paths.recordDiamond);
      balance.append(element('span',''),icon);
      this.dialog.panel.append(balance);
    }
    balance.firstElementChild!.textContent = `${t('MX_DiamondBalance','钻石余额')}: ${this.balance === undefined ? '—' : this.balance.toLocaleString('en-US')}`;
  }

  private syncPropButtons(): void {
    clearTimeout(this.propTimer);
    const data = this.emojis?.data;
    const buttons = this.dialog.panel.querySelectorAll<HTMLButtonElement>('.mx-player-profile-prop');
    if (!data || !buttons.length) return;
    const remaining = data.throwCooldownRemainingMs;
    buttons.forEach(button => button.disabled = data.throwPending || remaining > 0);
    // The request completion event wakes the panel even when the reply takes over a second.
    if (!data.throwPending && remaining > 0) {
      this.propTimer = setTimeout(() => this.syncPropButtons(), Math.ceil(remaining));
    }
  }

  private renderProps(): void {
    if (!this.player || !this.isOther()) return;
    const actions = this.dialog.panel.querySelector<HTMLElement>('.mx-player-profile-actions') ?? element('div','mx-player-profile-actions');
    const list = actions.querySelector<HTMLElement>('.mx-player-profile-props') ?? element('div','mx-player-profile-props');
    const buttons: HTMLButtonElement[] = [];
    if (this.canUseProps()) {
      const items = this.propOrder ?? props.map(([,type,label]) => [type,label] as const);
      for (const [type,label] of items) {
        const index = props.findIndex(item => item[1] === type);
        const entry = props[index];
        if (!entry) continue;
        const [code] = entry;
        const prop = this.emojis?.data.propList.find(item => item.propType === GameplayChatPropType.THROW_PROP && item.propCode === code);
        if (!prop && !this.propOrder) continue;
        const price = Number(prop?.payPrice) || 0;
        const cost = !prop || EmojiPropRules.isPropFree(prop) || price <= 0 ? '' : this.records?.config.global.isChannelDiamondFreeMode ? StringHelper.GetLongString(price) : String(price);
        const button = list.querySelector<HTMLButtonElement>(`button[data-prop-type="${type}"]`) ?? element('button','mx-player-profile-prop');
        button.type = 'button'; button.dataset.propType = String(type); button.setAttribute('aria-label',`${label}${cost}`);
        const artwork = this.propIcons?.[code];
        if (!button.firstChild && artwork) {
          const icon = element('img', 'mx-player-profile-prop-icon');
          icon.alt = '';
          icon.src = artwork;
          icon.style.objectFit = 'contain';
          button.append(icon);
        } else if (!button.firstChild) {
          const icon = element('span', 'mx-player-profile-prop-icon');
          SpriteAtlas.paint(icon, (config.paths as Record<string,string>)[`playerProp${index + 1}`]!);
          button.append(icon);
        }
        const oldCost = button.querySelector('.mx-player-profile-prop-cost');
        if (oldCost?.textContent !== cost) oldCost?.remove();
        if (cost && oldCost?.textContent !== cost) {
          const badge = element('span','mx-player-profile-prop-cost');
          const currency = element('span','mx-player-profile-prop-currency');
          SpriteAtlas.paint(currency, this.records?.config.global.isChannelDiamondFreeMode ? config.paths.emojiUc : config.paths.emojiDiamond);
          badge.append(document.createTextNode(cost), currency); button.append(badge);
        }
        button.onclick = () => void this.run(() => this.emojis!.throwProp(this.player!.userRid!,prop ?? null,type));
        buttons.push(button);
      }
    }
    if (buttons.length) {
      if (list.childElementCount !== buttons.length || buttons.some((b, i) => b !== list.children[i])) list.replaceChildren(...buttons);
      if (!list.parentNode) actions.prepend(list);
      if (!actions.parentNode) this.dialog.panel.append(actions);
      this.syncPropButtons();
    } else {
      list.remove();
      if (!actions.childElementCount) actions.remove();
    }
  }

  private renderActions(): void {
    this.dialog.panel.querySelector('.mx-player-profile-actions')?.remove();
    if (!this.player || !this.isOther()) return;
    const actions = element('div','mx-player-profile-actions');
    if (this.canManage()) {
      const controls = element('div','mx-player-profile-controls');
      const add = (label: string, click: () => void) => {const button = element('button','',label); button.type='button'; button.onclick=click; controls.append(button);};
      const data = this.records!.data;
      if (data.canManageRoom('userStandUp')) add(t('MX_AdminStand','站起玩家'), () => this.confirm(() => i18nMgr.Get('UITexasRoomManagerOpTips7',[this.profile?.basic?.nick_name || this.player!.name],'确定将{0}从当前牌桌站起吗？'), () => void this.run(() => this.records!.managePlayer(this.player!.userRid!,'stand'), () => this.close())));
      if (data.canManageRoom('userLeave')) add(t('MX_AdminLeave','踢出玩家'), () => this.confirm(() => i18nMgr.Get('UITexasRoomManagerOpTips8',[this.profile?.basic?.nick_name || this.player!.name],'确定将{0}踢出当前牌桌吗？'), () => void this.run(() => this.records!.managePlayer(this.player!.userRid!,'leave'), () => this.close())));
      const mute = element('button','');
      mute.type = 'button';
      mute.dataset.profileToggle = 'mute';
      mute.onclick = () => {
        const next = !this.muted;
        void this.run(() => this.records!.setPlayerMuted(this.player!.userRid!, next), () => {
          this.muted = next;
          this.refreshToggles();
        });
      };
      controls.append(mute);
      actions.append(controls);
    }
    const media=this.records?.media;
    if(media?.config.isInVideoRoom&&this.isOther()&&this.player.userRid){
      const uid=this.player.userRid;
      const row=element('div','mx-player-profile-controls mx-player-media');
      for(const kind of (media.setting.enableCamera?['audio','video']:['audio']) as Array<'audio'|'video'>){
        const button=element('button','');
        button.type='button';
        button.dataset.profileToggle=kind;
        button.style.backgroundImage=`url("${resourceURL(config.paths.btnbg)}")`;
        const icon=element('img','');icon.src=resourceURL(kind==='video'?config.paths.videoicon:config.paths.sndicon);icon.alt='';button.prepend(icon);
        button.append(element('span',''));
        button.onclick=()=>void this.run(()=>media.toggleRemote(kind,uid),()=>this.refreshToggles());row.append(button);
      }
      actions.append(row);
    }
    if (actions.childElementCount) {
      this.dialog.panel.append(actions);
      this.refreshToggles();
    }
    this.renderProps();
  }

  // Update the current controls in place, even if the profile refreshed during the request.
  private refreshToggles(): void {
    const uid = this.player?.userRid;
    const media = this.records?.media;
    for (const button of this.dialog.panel.querySelectorAll<HTMLButtonElement>('button[data-profile-toggle]')) {
      const kind = button.dataset.profileToggle;
      if (kind === 'mute') {
        button.dataset.active = String(this.muted);
        button.textContent = this.muted ? t('MX_Unmute','取消禁言') : t('MX_Mute','禁言');
      } else if (media && uid && (kind === 'audio' || kind === 'video')) {
        const state = media.remoteState(kind, uid);
        button.dataset.active = String(!state.blocked);
        button.disabled = !state.available;
        button.querySelector('span')!.textContent = i18nMgr.Get(`MX_${state.blocked?'Open':'Close'}${kind==='video'?'Video':'Audio'}`);
      }
    }
  }

  refreshLanguage(): void { this.dialog.refreshTitle(); this.render(); }
  onFrameResize(width: number, height: number): void {
    // The admin controls and two rows of props share this frame with the stats.
    // Fit the complete CC-style dialog, rather than clipping its last row.
    const scale = Math.min(config.layout.maxScale, width / config.layout.fitWidth, (height - 16) / config.layout.fitHeight);
    this.root.style.setProperty('--player-profile-unit', `${scale}px`);
  }
  close(): void {
    clearTimeout(this.propTimer);
    this.offThrowState?.();
    this.offThrowState = undefined;
    clearTimeout(this.refreshTimer);
    this.refreshTimer = undefined;
    this.offBalance?.();
    this.offBalance = undefined;
    this.dialog.show(false);
    // Hiding the panel may blur a remark editor. Invalidate its UI callback too.
    ++this.generation;
    this.confirmDialog?.close('player-admin');
    this.player = undefined;
    this.profile = undefined;
    this.balance = undefined;
    this.dialog.header.querySelector('.mx-player-profile-header')?.remove();
    this.dialog.body.replaceChildren();
    this.dialog.footer.replaceChildren();
    this.dialog.panel.querySelector('.mx-player-profile-actions')?.remove();
    this.dialog.panel.querySelector('.mx-player-profile-balance')?.remove();
    this.dialog.status.textContent = '';
  }
  destroy(): void { this.offPartner(); this.close(); this.dialog.destroy(); }
}
