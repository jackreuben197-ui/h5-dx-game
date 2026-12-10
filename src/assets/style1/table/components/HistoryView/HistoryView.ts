import { ChipFormatter } from '../../../../../logic/ChipFormatter.js';
import config from './config.json';
import type { ReplayHandData } from '../../../../../data/ReplayHandData.js';
import { HistoryController } from '../../../../../logic/HistoryController.js';
import { BindingScope } from '../../../../../binding/BindingScope.js';
import { bindEvent } from '../../../../../binding/bindEvent.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { RecordDialogView } from '../RecordDialogView/RecordDialogView.js';
import { RecordPaginationView } from '../RecordPaginationView/RecordPaginationView.js';
import { SpriteAtlas } from '../../SpriteAtlas.js';
import { HistoryScoreView } from '../HistoryScoreView/HistoryScoreView.js';
import { HistoryPlayerView } from '../HistoryPlayerView/HistoryPlayerView.js';
import { HistoryStreetView } from '../HistoryStreetView/HistoryStreetView.js';
import { element } from '../../dom.js';
const t = (key: string, fallback: string) => i18nMgr.Get(key, [], fallback);
export class HistoryView {
    readonly dialog: RecordDialogView;
    readonly root: HTMLElement;
    private bindings = new BindingScope(this);
    private room = element('div', 'mx-record-room');
    private pagination: RecordPaginationView;
    private details = element('button', 'mx-history-details');
    private detailsLabel = element('span', '');
    private detailsArrow = element('span', 'mx-record-icon');
    private balanceLabel = element('span', 'mx-history-balance-label');
    private balanceValue = element('span', '');
    private renderedHand?: number;
    private renderedData?: ReplayHandData;
    private renderedDetails?: boolean;
    private renderedLanguage?: string;
    private collect = element('button', '');
    private peek = element('button', '');
    private reveal = element('button', '');
    private balance = element('span', 'mx-history-balance');
    private retry = element('button', '');
    private renderedBB?: boolean;
    constructor(readonly controller: HistoryController, private readonly showBB = () => false) {
        this.dialog = new RecordDialogView(() => t('UITexas_History_paipu', '牌谱'), () => controller.close(), 'right', config.layout.dockTop);
        this.root = this.dialog.root;
        this.root.classList.add('mx-history-overlay');
        this.dialog.header.append(this.room);
        SpriteAtlas.paint(this.detailsArrow, config.paths.recordDetails);
        this.details.append(this.detailsLabel, this.detailsArrow);
        const diamond = element('span', 'mx-record-icon');
        SpriteAtlas.paint(diamond, config.paths.recordDiamond);
        const balanceLine = element('span', 'mx-history-balance-value');
        balanceLine.append(diamond, this.balanceValue);
        this.balance.append(this.balanceLabel, balanceLine);
        this.pagination = new RecordPaginationView(page => void controller.go(page));
        this.details.onclick = () => controller.details();
        this.collect.onclick = () => void controller.collect();
        this.peek.onclick = () => void controller.watch('peek');
        this.reveal.onclick = () => void controller.watch('reveal');
        this.retry.onclick = () => void controller.go(controller.state.page);
        for (const button of [this.details, this.collect, this.peek, this.reveal, this.retry])
            button.type = 'button';
        const actions = element('div', 'mx-record-tabs mx-history-collect-actions');
        actions.append(this.collect, this.retry);
        const watch = element('div', 'mx-record-tabs mx-history-watch');
        watch.append(this.peek, this.reveal);
        const controls = element('div', 'mx-history-footer-actions');
        controls.append(watch);
        this.balance.hidden = true;
        this.dialog.footer.append(this.balance, controls, this.pagination.root, actions);
        this.bindings.bind({ panel: controller });
        i18nMgr.register(this);
    }
    refreshLanguage(): void { this.render(); }
    @bindEvent(HistoryController.CHANGE, 'panel')
    private render(): void {
        const { state, records } = this.controller;
        this.dialog.show(state.open);
        if (!state.open) {
            this.renderedData = undefined;
            this.renderedHand = undefined;
            this.dialog.body.replaceChildren();
            this.room.replaceChildren();
            this.balance.hidden = true;
            return;
        }
        const { data, model } = state;
        const busy = state.loading || !!state.buying || state.collecting;
        this.pagination.update(state.page, state.total, busy);
        this.pagination.labels(t('UITexasReport_hand', '手数'), t('MX_PreviousHand', '上一手'), t('MX_NextHand', '下一手'));
        this.detailsLabel.textContent = t('MX_HistoryDetails', '查看详情');
        this.detailsArrow.style.transform = state.details ? 'scaleY(-1)' : '';
        this.details.setAttribute('aria-expanded', String(state.details));
        this.details.setAttribute('aria-pressed', String(state.details));
        this.details.disabled = !model;
        this.collect.textContent = state.collecting ? '…' : t(state.collected ? 'MX_Collected' : 'MX_Collect', state.collected ? '已收藏' : '收藏');
        const star = element('span', 'mx-record-icon');
        SpriteAtlas.mask(star, config.paths.recordFavorite, state.collected ? '#ffd957' : '#fff');
        this.collect.prepend(star);
        this.collect.setAttribute('aria-pressed', String(state.collected));
        this.collect.disabled = !model?.hasMe || !state.collectReady || busy || !!state.quoteLoading;
        this.collect.hidden = !model?.hasMe;
        const quote = state.quote;
        const showPrice = (button: HTMLButtonElement, label: string, value?: number) => {
            button.textContent = label;
            if (value === undefined) {
                button.append(' …');
            } else if (!quote?.privateUc || value > 0) {
                const icon = element('span', 'mx-record-icon');
                SpriteAtlas.paint(icon, quote?.privateUc ? config.paths.emojiUc : config.paths.recordDiamond);
                button.append(' ', icon, ` ${value}`);
            }
        };
        if (quote?.privateUc && !state.collected && quote.collectPrice) {
            const icon = element('span', 'mx-record-icon');
            SpriteAtlas.paint(icon, config.paths.emojiUc);
            this.collect.append(' · ', icon, ` ${quote.collectPrice}`);
        }
        showPrice(this.peek, t('UITexas_payLookHandCard', '偷偷看'), quote?.peekPrice);
        const revealLabel = t('UIViewAllPublicCards', '发发看');
        if (quote?.freeCount)
            this.reveal.textContent = `${revealLabel} ${t('UIMIneVIPFreeTip', '免费')} ${quote.freeCount}`;
        else
            showPrice(this.reveal, revealLabel, quote?.revealPrice);
        this.peek.hidden = !quote?.canPeek;
        this.reveal.hidden = !quote?.canReveal;
        this.peek.disabled = busy || !!state.quoteLoading;
        this.reveal.disabled = busy || !!state.quoteLoading;
        // Wallet balance is independent of the hand. Keep the last confirmed value while pricing loads.
        if (quote) {
            this.balance.hidden = quote.privateUc || quote.balance === undefined;
            this.balanceValue.textContent = quote.balance !== undefined ? quote.balance.toLocaleString('en-US') : '';
        }
        this.balanceLabel.textContent = t('UITexasRecord_DiamondTotalCount', '钻石总数');
        this.retry.textContent = t('MX_Retry', '重试');
        this.retry.hidden = !state.error;
        this.dialog.status.textContent = state.error || (state.loading ? t('MX_Loading', '加载中…') : '');
        this.dialog.body.setAttribute('aria-busy', String(state.loading));
        this.root.dataset.pending = String(!data && (state.loading || !!state.error));
        // Quotes, collection state and loading flags must not rebuild the cards or reset scrolling.
        if (!data || !model) {
            if (!this.renderedData) {
                this.room.textContent = String(records.target.roomID);
                if (!state.loading && !state.error) this.dialog.body.replaceChildren(element('p', 'mx-record-empty', t('UICareerRecordNon', '暂无数据')));
            }
            return;
        }
        const language = i18nMgr.getCurrentLocale();
        if (this.renderedData === data && this.renderedDetails === state.details && this.renderedLanguage === language && this.renderedBB === this.showBB()) return;
        this.room.replaceChildren();
        {
            const name = element('span', 'mx-history-room-name', data.s.name);
            const roomIcon = element('span', 'mx-record-icon'); SpriteAtlas.paint(roomIcon, config.paths.recordRoom); name.prepend(roomIcon);
            const count = element('span', 'mx-history-room-count', `${model.playerCount}/${data.s.table.seatcount}`);
            const people = element('span', 'mx-record-icon'); SpriteAtlas.paint(people, config.paths.recordPeople); count.prepend(people);
            this.room.append(element('span', '', `${data.s.rid}-${data.s.hand}`), element('span', '', `${ChipFormatter.amount(data.s.table.sb.bet)}/${ChipFormatter.amount(data.s.table.bb.bet)}`), name, count);
        }
        const blind = data.s.table.bb.bet / 2;
        const amount = (wire: number) => ChipFormatter.tableAmount(wire, blind, blind > 0 && this.showBB());
        const content = this.dialog.body;
        const scroll = this.renderedHand === state.page ? content.scrollTop : 0;
        this.renderedHand = state.page;
        this.renderedData = data;
        this.renderedDetails = state.details;
        this.renderedLanguage = language;
        this.renderedBB = this.showBB();
        content.replaceChildren();
        const cardCount = Math.max(2, data.d?.length ?? 0, ...model.players.map(player => player.handCards?.length ?? 0));
        const players = element('div', 'mx-history-players');
        const { btn, sb, bb } = data.s.table;
        players.append(...model.players.map(player => {
            const roles = [player.seatID === btn && 'D', player.seatID === sb.sn && 'SB', player.seatID === bb.sn && 'BB'].filter(Boolean).join(' · ');
            return new HistoryPlayerView(player, model, amount, roles).root;
        }));
        content.append(players, this.details);
        if (state.details) {
            if (model.hasResult) content.append(new HistoryScoreView(t('UITexas_History_paipu', '牌谱'), model.players, model, cardCount, model.haveSecondCard ? 'dual' : 'first', amount).root);
            content.append(element('h3', 'mx-history-process-title', t('UITexas_History_xxgc', '详细过程')));
            for (const [title, street, count] of [['Preflop', model.preflop, 0], ['Flop', model.flop, 3], ['Turn', model.turn, 4], ['River', model.river, 5]] as const) {
                if (street.rows.length)
                    content.append(new HistoryStreetView(title, street, model.publicCards.slice(0, count), amount).root);
            }
            if (model.hasResult) {
                content.append(new HistoryScoreView('Showdown', model.winners, model, cardCount, 'first', amount).root);
                if (model.haveSecondCard) content.append(new HistoryScoreView('Showdown2', model.winners, model, cardCount, 'second', amount).root);
            }
        }
        content.scrollTop = scroll;
    }
    open(): void { this.controller.open(); }
    onFrameResize(width: number, height: number): void { this.dialog.onFrameResize(width, height); }
    destroy(): void { this.bindings.destroy(); this.controller.destroy(); this.dialog.destroy(); }
}
