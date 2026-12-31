// MX-only UI strings missing from the shared CC language package.
export const supplement: Record<string, Record<string, string>> = {
  DX_TableRulesAntiCheatEnabled: {
    cn: '请注意，本牌桌重要防作弊功能已开启',
    zh: '請注意，本牌桌重要防作弊功能已開啟',
    en: 'Please note: key anti-cheat features are enabled at this table.',
    pt: 'Atenção: os principais recursos antitrapaça estão ativados nesta mesa.',
  },
  UIGameplaySetting_OneKeyMute: {cn:'一键静音', zh:'一鍵靜音', en:'Mute All', pt:'Silenciar todos'},
  UIGameplaySetting_OneKeyPowerSaving: {cn:'一键省电', zh:'一鍵省電', en:'Power Saving', pt:'Economia de energia'},
  Fishbase_ChatOverlay: {cn:'聊天弹幕', zh:'聊天彈幕', en:'Chat overlay', pt:'Chat sobreposto'},
  Fishbase_OriginalCardBack: {cn:'初代原版', zh:'初代原版', en:'Original card back', pt:'Verso original'},
  Fishbase_ChipStyle: {cn:'筹码样式', zh:'籌碼樣式', en:'Chip style', pt:'Estilo das fichas'},
  Fishbase_ClassicChips: {cn:'经典筹码', zh:'經典籌碼', en:'Classic chips', pt:'Fichas clássicas'},
  Fishbase_ProfessionalChips: {cn:'职业筹码', zh:'職業籌碼', en:'Professional chips', pt:'Fichas profissionais'},
  Fishbase_Desk_GoldRimClaret: {cn:'金边酒红', zh:'金邊酒紅', en:'Gilded Claret', pt:'Bordô Dourado'},
  Fishbase_Desk_VelvetClaret: {cn:'紫檀酒红', zh:'紫檀酒紅', en:'Plum Claret', pt:'Bordô Ameixa'},
  Fishbase_Desk_PineGreen: {cn:'松林叠翠', zh:'松林疊翠', en:'Pine Grove', pt:'Pinhal Verde'},
  Fishbase_Desk_GraphiteMist: {cn:'石墨烟灰', zh:'石墨煙灰', en:'Smoky Graphite', pt:'Grafite Fumê'},
  Fishbase_Desk_MistyBlue: {cn:'雾海苍蓝', zh:'霧海蒼藍', en:'Misty Blue', pt:'Azul Neblina'},
  Fishbase_Desk_JadeRipple: {cn:'碧水微澜', zh:'碧水微瀾', en:'Jade Ripple', pt:'Ondas de Jade'},
  Fishbase_Desk_BronzeDunes: {cn:'古铜金沙', zh:'古銅金沙', en:'Bronze Dunes', pt:'Dunas de Bronze'},
  Fishbase_Desk_StarVelvet: {cn:'星夜紫绒', zh:'星夜紫絨', en:'Violet Starlight', pt:'Violeta Estelar'},
  Fishbase_Desk_WinterLake: {cn:'冰湖雪境', zh:'冰湖雪境', en:'Winter Lake', pt:'Lago de Inverno'},
  Fishbase_Desk_GildedOnyx: {cn:'曜黑鎏金', zh:'曜黑鎏金', en:'Gilded Onyx', pt:'Ônix Dourado'},
  Fishbase_Desk_MidnightBlue: {cn:'午夜靛蓝', zh:'午夜靛藍', en:'Midnight Indigo', pt:'Índigo da Noite'},
  Fishbase_Desk_CoralDeep: {cn:'深海珊瑚', zh:'深海珊瑚', en:'Coral Depths', pt:'Coral Abissal'},
  Fishbase_Desk_CrimsonVelvet: {cn:'绛红丝绒', zh:'絳紅絲絨', en:'Crimson Velvet', pt:'Veludo Carmesim'},
  Fishbase_Desk_JadeOnyx: {cn:'墨边翡翠', zh:'墨邊翡翠', en:'Onyx Jade', pt:'Jade e Ônix'},
  Fishbase_Desk_MeadowGreen: {cn:'春野新绿', zh:'春野新綠', en:'Spring Meadow', pt:'Prado de Primavera'},
  MX_UploadDiagnostics:{cn:'上传诊断日志',zh:'上傳診斷日誌',en:'Upload diagnostics',pt:'Enviar diagnóstico'},
  MX_DiagnosticsUploaded:{cn:'诊断日志已上传，诊断编号：',zh:'診斷日誌已上傳，診斷編號：',en:'Diagnostics uploaded. ID:',pt:'Diagnóstico enviado. ID:'},
  MX_CopyDiagnosticID:{cn:'复制诊断编号',zh:'複製診斷編號',en:'Copy diagnostic ID',pt:'Copiar ID'},
  MX_DiagnosticsUploadFailed:{cn:'诊断日志暂未上传，请稍后重试',zh:'診斷日誌暫未上傳，請稍後重試',en:'Diagnostics not uploaded. Try again later.',pt:'Diagnóstico não enviado. Tente mais tarde.'},
  // Compatibility with older H5 hosts and packaged runtimes lacking UICommon_Coin.
  UICommon_Coin:{cn:'币',zh:'幣',en:'Coins',pt:'Moedas'},
  MX_CoverHand:{cn:'盖住手牌',zh:'蓋住手牌',en:'Cover hand',pt:'Ocultar cartas'},
  MX_OpenHand:{cn:'打开手牌',zh:'打開手牌',en:'Open hand',pt:'Abrir cartas'},
  MX_SqueezeTime:{cn:'时间',zh:'時間',en:'Time',pt:'Tempo'},
  MX_SqueezeOpen:{cn:'打开',zh:'打開',en:'Open',pt:'Abrir'},
  MX_SqueezeUpHint:{cn:'向上搓牌',zh:'向上搓牌',en:'Swipe up to peek',pt:'Deslize para ver'},
  MX_SqueezeReleaseHint:{cn:'松手看牌',zh:'鬆手看牌',en:'Release to reveal',pt:'Solte para ver'},
  MX_SqueezeWaitTurnHint:{cn:'轮到您操作时才可打开',zh:'輪到您操作時才可打開',en:'Available on your turn',pt:'Disponível na sua vez'},
  MX_CardSqueeze:{cn:'搓牌',zh:'搓牌',en:'Card squeeze',pt:'Espiar cartas'},
  MX_TotalDuration:{cn:'总时长',zh:'總時長',en:'Total duration',pt:'Duração total'},
  // Compatibility fallbacks until older H5 hosts update their shared UIPlayerInfo_* runtime.
  MX_LongVpipRate:{cn:'长牌入池率',zh:'長牌入池率',en:'Full-deck VPIP',pt:'VPIP do baralho completo'},
  MX_ShortVpipRate:{cn:'短牌入池率',zh:'短牌入池率',en:'Short-deck VPIP',pt:'VPIP de baralho curto'},
  MX_FoldRate:{cn:'弃牌率',zh:'棄牌率',en:'Fold rate',pt:'Taxa de fold'},
  MX_BBAmount:{cn:'BB',zh:'BB',en:'BB',pt:'BB'},
  MX_SquidRoundEnded:{cn:'本轮鱼游戏结束',zh:'本輪魚遊戲結束',en:'Squid round finished',pt:'Rodada de lula encerrada'},
  MX_SquidStand:{cn:'站起',zh:'站起',en:'Stand up',pt:'Levantar'},
  MX_InsurancePlayers:{cn:'人底池',zh:'人底池',en:'players in pot',pt:'jogadores no pote'},
  MX_InsuranceOdds:{cn:'赔率',zh:'賠率',en:'Odds',pt:'Cotações'},
  MX_AmountDisplay:{"cn": "金额显示", "zh": "金額顯示", "en": "Amount display", "pt": "Exibição de valores"},
  MX_NumberAmount:{"cn": "数字", "zh": "數字", "en": "Numbers", "pt": "Números"},
  MX_CardBacks:{"cn": "牌背设置", "zh": "牌背設定", "en": "Card backs", "pt": "Verso das cartas"},
  MX_DisplaySize:{"cn": "大小调节", "zh": "大小調節", "en": "Display size", "pt": "Tamanho"},
  MX_PublicCardSize:{"cn": "公共牌", "zh": "公共牌", "en": "Board", "pt": "Mesa"},
  MX_TableTextSize:{"cn": "桌面文字", "zh": "桌面文字", "en": "Text", "pt": "Texto"},
  MX_BetButtonSize:{"cn": "下注按钮", "zh": "下注按鈕", "en": "Buttons", "pt": "Botões"},
  MX_TableLayout:{"cn": "房间布局", "zh": "房間佈局", "en": "Table layout", "pt": "Disposição"},
  MX_TableStyle:{"cn": "牌桌风格", "zh": "牌桌風格", "en": "Table style", "pt": "Estilo"},
  MX_ImageFelt:{"cn": "图片桌布", "zh": "圖片桌布", "en": "Image felt", "pt": "Feltro com imagem"},
  MX_SolidFelt:{"cn": "纯色桌布", "zh": "純色桌布", "en": "Solid felt", "pt": "Cor sólida"},
  MX_Layout_original:{"cn": "初代牌桌", "zh": "初代牌桌", "en": "Original", "pt": "Original"},
  MX_Layout_balanced:{"cn": "均衡环形", "zh": "均衡環形", "en": "Balanced", "pt": "Equilibrada"},
  MX_Layout_oval:{"cn": "竞技椭圆", "zh": "競技橢圓", "en": "Competitive oval", "pt": "Oval"},
  MX_Layout_classic:{"cn": "经典牌桌", "zh": "經典牌桌", "en": "Classic", "pt": "Clássica"},
  MX_ProfessionalPending:{cn:'职业模式 · 横屏（开发中）',zh:'職業模式 · 橫屏（開發中）',en:'Professional · Landscape (coming soon)',pt:'Profissional · Paisagem (em breve)'},
  MX_SliderSubmit:{cn:'滑杆投注方式',zh:'滑桿投注方式',en:'Slider betting',pt:'Aposta pelo controle'},
  MX_SliderRelease:{cn:'松开即投注',zh:'鬆開即投注',en:'Bet on release',pt:'Apostar ao soltar'},
  MX_SliderConfirm:{cn:'点击确认后投注',zh:'點擊確認後投注',en:'Confirm to bet',pt:'Confirmar aposta'},
  MX_BettingLayout:{cn:'下注布局',zh:'下注佈局',en:'Betting layout',pt:'Layout de apostas'},
  MX_BettingOriginal:{cn:'原始布局',zh:'原始佈局',en:'Original',pt:'Original'},
  MX_BettingRound:{cn:'全圆布局',zh:'全圓佈局',en:'Round',pt:'Circular'},
  MX_BettingMixed:{cn:'方圆布局',zh:'方圓佈局',en:'Mixed',pt:'Misto'},
  MX_OneKeyMuteDesc:{cn:'开启后关闭所有人的语音',zh:'開啟後關閉所有人的語音',en:'Mutes all players\' voice',pt:'Silencia a voz de todos'},
  MX_OneKeyPowerSavingDesc:{cn:'开启后关闭所有人的视频',zh:'開啟後關閉所有人的視訊',en:'Turns off all players\' video',pt:'Desativa o vídeo de todos'},
  MX_ResetQuickSettings:{cn:'重置快捷加注',zh:'重設快捷加注',en:'Reset quick bets',pt:'Redefinir apostas rápidas'},
  MX_PlayerStatsPeriod:{cn:'仅展示近60天数据',zh:'僅展示近60天資料',en:'Only data from the last 60 days is shown.',pt:'Somente dados dos últimos 60 dias.'},
  MX_MediaPermission:{cn:'请允许浏览器使用所需的麦克风或摄像头权限后再入座。',zh:'請允許瀏覽器使用所需的麥克風或攝影機權限後再入座。',en:'Allow the required microphone or camera access before taking a seat.',pt:'Permita o acesso necessário ao microfone ou à câmera antes de sentar.'},
  MX_MicrophonePermissionRevoked:{cn:'麦克风权限已关闭，正在为你站起。请重新授权后再入座。',zh:'麥克風權限已關閉，正在為你站起。請重新授權後再入座。',en:'Microphone access was revoked. Requesting to stand up. Allow access before taking a seat again.',pt:'O acesso ao microfone foi revogado. Solicitando saída do assento. Permita o acesso antes de sentar novamente.'},
  MX_MicrophoneCaptureEnded:{cn:'麦克风录音已停止，正在为你站起。请检查麦克风后再入座。',zh:'麥克風錄音已停止，正在為你站起。請檢查麥克風後再入座。',en:'Microphone recording stopped. Requesting to stand up. Check your microphone before taking a seat again.',pt:'A gravação do microfone parou. Solicitando saída do assento. Verifique o microfone antes de sentar novamente.'},
  MX_MicrophoneStandupFailed:{cn:'自动站起失败，请手动站起或稍后重试。',zh:'自動站起失敗，請手動站起或稍後重試。',en:'Could not stand up automatically. Stand up manually or try again later.',pt:'Não foi possível sair do assento automaticamente. Saia manualmente ou tente novamente mais tarde.'},
  MX_OpenAudio:{cn:'打开音频',zh:'開啟音訊',en:'Enable audio',pt:'Ativar áudio'},
  MX_CloseAudio:{cn:'关闭音频',zh:'關閉音訊',en:'Disable audio',pt:'Desativar áudio'},
  MX_OpenVideo:{cn:'打开视频',zh:'開啟視訊',en:'Enable video',pt:'Ativar vídeo'},
  MX_CloseVideo:{cn:'关闭视频',zh:'關閉視訊',en:'Disable video',pt:'Desativar vídeo'},
  MX_Pay:{cn:'支付',zh:'支付',en:'Pay',pt:'Pagar'},
  MX_DiamondTraderOnly:{cn:'批发商专属',zh:'批發商專屬',en:'Wholesaler only',pt:'Exclusivo para atacadistas'},
  MX_Recommended:{cn:'推荐',zh:'推薦',en:'Recommended',pt:'Recomendado'},
  MX_DiamondTraderPay:{cn:'支付1000钻石',zh:'支付1000鑽石',en:'Pay 1,000 diamonds',pt:'Pagar 1.000 diamantes'},
  MX_AddressCopied:{cn:'复制成功',zh:'複製成功',en:'Address copied',pt:'Endereço copiado'},
  MX_AddressCopyFailed:{cn:'复制失败，请长按地址复制',zh:'複製失敗，請長按地址複製',en:'Copy failed. Select the address to copy it.',pt:'Não foi possível copiar. Selecione o endereço.'},
  MX_CopyAddress:{cn:'复制地址',zh:'複製地址',en:'Copy address',pt:'Copiar endereço'},
  MX_DiamondTraderTerms:{cn:'1、钻石批发商申请费为1000钻石，审核被拒后退还；\n2、申请通过后，需在60天内购买批发商专属钻石，否则资格将失效；\n3、批发商资格失效或者审批被拒需重新付费1000钻石申请；\n4、申请后，我们将通过系统消息联系您，请留意消息',zh:'申請費為1000鑽石，審核被拒後退還。通過後60天內須購買批發商專屬鑽石，否則資格失效；失效或被拒後重新申請須再次付費。請留意系統消息。',en:'Application costs 1,000 diamonds, refunded if rejected. Buy wholesaler diamonds within 60 days of approval to keep eligibility. Reapplication after expiration or rejection costs 1,000 diamonds. Watch system messages for updates.',pt:'A inscrição custa 1.000 diamantes, devolvidos se recusada. Após aprovação, compre diamantes exclusivos em 60 dias para manter a elegibilidade. Uma nova inscrição custa 1.000 diamantes. Acompanhe as mensagens do sistema.'},
  MX_Chat: {cn:'聊天',zh:'聊天',en:'Chat',pt:'Chat'},
  MX_Support: {cn:'客服',zh:'客服',en:'Support',pt:'Suporte'},
  MX_ChatSend: {cn:'发送',zh:'發送',en:'Send',pt:'Enviar'},
  MX_ChatQuick: {cn:'快捷语',zh:'快捷語',en:'Quick messages',pt:'Mensagens rápidas'},
  MX_ChatAndDanmu: {cn:'同时发送弹幕',zh:'聊天+彈幕',en:'Chat + overlay',pt:'Chat + sobreposição'},
  MX_Close: {"cn": "关闭", "zh": "關閉", "en": "Close", "pt": "Fechar"},
  MX_Retry: {"cn": "重试", "zh": "重試", "en": "Retry", "pt": "Tentar novamente"},
  MX_AverageProfit: {"cn": "场均盈亏", "zh": "場均盈虧", "en": "Average profit", "pt": "Lucro médio"},
  MX_WinRate: {"cn": "胜率", "zh": "勝率", "en": "Win rate", "pt": "Taxa de vitória"},
  MX_MyWinRate: {"cn": "我的胜率", "zh": "我的勝率", "en": "My win rate", "pt": "Minha chance de vitória"},
  MX_TotalGames: {"cn": "总局数", "zh": "總局數", "en": "Games", "pt": "Partidas"},
  MX_HandType: {"cn": "牌型", "zh": "牌型", "en": "Hand rank", "pt": "Tipo de mão"},
  MX_Loading: {"cn": "加载中…", "zh": "載入中…", "en": "Loading…", "pt": "Carregando…"},
  MX_PlayerStats: {"cn": "玩家资料", "zh": "玩家資料", "en": "Player statistics", "pt": "Estatísticas do jogador"},
  MX_PlayerData: {cn:'数据',zh:'數據',en:'Data',pt:'Dados'},
  MX_PlayerAllIn: {cn:'全下',zh:'全下',en:'All-in',pt:'All-in'},
  LabelPositive: {cn:'主动',zh:'主動',en:'Positive',pt:'Positive'},
  LabelPassive: {cn:'被动',zh:'被動',en:'Passive',pt:'Passive'},
  LabelBehind: {cn:'落后',zh:'落後',en:'Behind',pt:'Behind'},
  LabelLeading: {cn:'领先',zh:'領先',en:'Leading',pt:'Leading'},
  MX_AddRemark: {cn:'添加备注名',zh:'新增備註名',en:'Add a remark',pt:'Adicionar observação'},
  MX_GiftDiamonds: {cn:'赠送钻石',zh:'贈送鑽石',en:'Gift diamonds',pt:'Enviar diamantes'},
  MX_DiamondBalance: {cn:'钻石余额',zh:'鑽石餘額',en:'Diamond balance',pt:'Saldo de diamantes'},
  MX_Mute: {cn:'禁言',zh:'禁言',en:'Mute',pt:'Silenciar'},
  MX_Unmute: {cn:'取消禁言',zh:'取消禁言',en:'Unmute',pt:'Reativar chat'},
  MX_AdminStand: {cn:'站起玩家',zh:'站起玩家',en:'Stand player up',pt:'Levantar jogador'},
  MX_AdminLeave: {cn:'踢出玩家',zh:'踢出玩家',en:'Remove player',pt:'Remover jogador'},
  MX_Cancel: {cn:'取消',zh:'取消',en:'Cancel',pt:'Cancelar'},
  MX_Confirm: {cn:'确定',zh:'確定',en:'Confirm',pt:'Confirmar'},
  MX_AllInActive: {cn:'主动全下',zh:'主動全下',en:'Active all-in',pt:'All-in ativo'},
  MX_AllInPassive: {cn:'被动全下',zh:'被動全下',en:'Passive all-in',pt:'All-in passivo'},
  MX_AllInBehind: {cn:'落后全下',zh:'落後全下',en:'All-in from behind',pt:'All-in em desvantagem'},
  MX_AllInAhead: {cn:'领先全下',zh:'領先全下',en:'All-in while ahead',pt:'All-in em vantagem'},
  MX_NoData: {cn:'暂无数据',zh:'暫無數據',en:'No data',pt:'Sem dados'},
  MX_Female: {cn:'女',zh:'女',en:'Female',pt:'Feminino'},
  MX_Male: {cn:'男',zh:'男',en:'Male',pt:'Masculino'},
  MX_HistoryDetails: {cn: '查看详情', zh: '查看詳情', en: 'View details', pt: 'Ver detalhes'},
  MX_EmojiSitFirst: {cn:'请先坐下再发送表情',zh:'請先坐下再發送表情',en:'Take a seat to send an emoji',pt:'Sente-se para enviar um emoji'},
  MX_EmojiUnavailable: {cn:'该表情暂不可用，请重新打开',zh:'該表情暫不可用，請重新開啟',en:'Emoji unavailable. Reopen the panel.',pt:'Emoji indisponível. Reabra o painel.'},
  MX_EmojiSendFailed: {cn:'表情发送失败',zh:'表情發送失敗',en:'Could not send emoji',pt:'Não foi possível enviar o emoji'},
  MX_EmojiLoadFailed: {cn:'表情加载失败，请重新打开',zh:'表情載入失敗，請重新開啟',en:'Could not load emoji. Reopen the panel.',pt:'Falha ao carregar emoji. Reabra o painel.'},
  MX_EmojiEmpty: {cn:'暂无可用表情',zh:'暫無可用表情',en:'No emojis available',pt:'Nenhum emoji disponível'},
  MX_OnlyAtTable: {"cn": "只显示桌面玩家", "zh": "只顯示桌面玩家", "en": "Players at table only", "pt": "Somente jogadores na mesa"},
  MX_Observers: {"cn": "观众", "zh": "觀眾", "en": "Spectators", "pt": "Espectadores"},
  MX_Collected: {"cn": "已收藏", "zh": "已收藏", "en": "Favorited", "pt": "Favoritado"},
  MX_Collect: {"cn": "收藏", "zh": "收藏", "en": "Favorite", "pt": "Favoritar"},
  MX_NextHand: {"cn": "下一手", "zh": "下一手", "en": "Next hand", "pt": "Próxima mão"},
  MX_PreviousHand: {"cn": "上一手", "zh": "上一手", "en": "Previous hand", "pt": "Mão anterior"},
  MX_ReportRound: {"cn": "轮次", "zh": "輪次", "en": "Round", "pt": "Rodada"},
  MX_PreviousRound: {"cn": "上一轮", "zh": "上一輪", "en": "Previous round", "pt": "Rodada anterior"},
  MX_NextRound: {"cn": "下一轮", "zh": "下一輪", "en": "Next round", "pt": "Próxima rodada"},
  MX_PreviousPage: {cn:'上一页',zh:'上一頁',en:'Previous page',pt:'Página anterior'},
  MX_ReturnToTable: {cn:'返回牌桌',zh:'返回牌桌',en:'Return to table',pt:'Voltar à mesa'},
  "MX_ConfirmRaise": {
    "cn": "确认加注",
    "zh": "確認加注",
    "en": "Confirm raise",
    "pt": "Confirmar aumento"
  },
  "MX_TableActions": {
    "cn": "牌桌操作",
    "zh": "牌桌操作",
    "en": "Table actions",
    "pt": "Ações da mesa"
  },
  "MX_RaiseAmount": {
    "cn": "加注金额",
    "zh": "加注金額",
    "en": "Raise amount",
    "pt": "Valor do aumento"
  },
  "MX_YouCanCheckForFreeFoldAnyway": {
    "cn": "现在可以免费过牌，仍要弃牌？",
    "zh": "現在可以免費過牌，仍要棄牌？",
    "en": "You can check for free. Fold anyway?",
    "pt": "Você pode passar sem pagar. Desistir mesmo assim?"
  },
  "MX_FoldAnyway": {
    "cn": "仍然弃牌",
    "zh": "仍然棄牌",
    "en": "Fold anyway",
    "pt": "Desistir mesmo assim"
  },
  "MX_ConfirmAllIn": {
    "cn": "确认全下",
    "zh": "確認全下",
    "en": "Confirm all-in",
    "pt": "Confirmar all-in"
  },
  "MX_SeatAndBuyIn": {
    "cn": "坐下与带入",
    "zh": "坐下與帶入",
    "en": "Seat and buy-in",
    "pt": "Sentar e comprar fichas"
  },
  "MX_BuyInDepositDetails": {
    "cn": "带入押金说明",
    "zh": "帶入押金說明",
    "en": "Buy-in deposit details",
    "pt": "Detalhes do depósito"
  },
  "MX_CloseBuyIn": {
    "cn": "关闭带入窗口",
    "zh": "關閉帶入視窗",
    "en": "Close buy-in",
    "pt": "Fechar compra de fichas"
  },
  "MX_LoadingBuyInDetails": {
    "cn": "正在获取带入信息",
    "zh": "正在取得帶入資訊",
    "en": "Loading buy-in details",
    "pt": "Carregando detalhes de entrada"
  },
  "MX_ReturnBuyIn": {
    "cn": "返场带入",
    "zh": "返場帶入",
    "en": "Return buy-in",
    "pt": "Retornar à mesa"
  },
  "MX_IPRestriction": {
    "cn": "IP 限制",
    "zh": "IP 限制",
    "en": "IP restriction",
    "pt": "Restrição de IP"
  },
  "MX_GPSRestriction": {
    "cn": "GPS 限制",
    "zh": "GPS 限制",
    "en": "GPS restriction",
    "pt": "Restrição de GPS"
  },
  "MX_LiveVoiceVideo": {
    "cn": "实时语音/视频",
    "zh": "即時語音／視訊",
    "en": "Live voice/video",
    "pt": "Áudio/vídeo ao vivo"
  },
  "MX_BuyInDeposit": {
    "cn": "带入筹码 + 押金",
    "zh": "帶入籌碼 + 押金",
    "en": "Buy-in + deposit",
    "pt": "Entrada + depósito"
  },
  "MX_CardBack": {
    "cn": "牌背",
    "zh": "牌背",
    "en": "Card back",
    "pt": "Verso da carta"
  },
  "MX_Hearts": {
    "cn": "红桃",
    "zh": "紅桃",
    "en": "Hearts",
    "pt": "Copas"
  },
  "MX_Diamonds": {
    "cn": "方块",
    "zh": "方塊",
    "en": "Diamonds",
    "pt": "Ouros"
  },
  "MX_TableNavigation": {
    "cn": "牌桌导航",
    "zh": "牌桌導覽",
    "en": "Table navigation",
    "pt": "Navegação da mesa"
  },
  "MX_TableLogo": {
    "cn": "牌桌标识",
    "zh": "牌桌標識",
    "en": "Table logo",
    "pt": "Logo da mesa"
  },
  "MX_ResourceLoadingProgress": {
    "cn": "资源加载进度",
    "zh": "資源載入進度",
    "en": "Resource loading progress",
    "pt": "Progresso do carregamento"
  },
  "MX_EnteringTable": {
    "cn": "正在进入牌桌",
    "zh": "正在進入牌桌",
    "en": "Entering table",
    "pt": "Entrando na mesa"
  },
  "MX_TableReady": {
    "cn": "牌桌已就绪",
    "zh": "牌桌已就緒",
    "en": "Table ready",
    "pt": "Mesa pronta"
  },
  "MX_FirstLoadingHint": {
    "cn": "首次加载可能需要一点时间，请稍候",
    "zh": "首次載入可能需要一點時間，請稍候",
    "en": "First load may take a moment, please wait",
    "pt": "O primeiro acesso pode levar um pouco mais de tempo."
  },
  "MX_UnableToEnterRoom": {
    "cn": "暂时无法进入房间",
    "zh": "暫時無法進入房間",
    "en": "Unable to enter room",
    "pt": "Não foi possível entrar na sala"
  },
  "MX_BackToLobby": {
    "cn": "返回大厅",
    "zh": "返回大廳",
    "en": "Back to lobby",
    "pt": "Voltar ao lobby"
  },
  "MX_ActionCountdown": {
    "cn": "操作倒计时",
    "zh": "操作倒數計時",
    "en": "Action countdown",
    "pt": "Tempo para agir"
  },
  "MX_PlayerAvatar": {
    "cn": "玩家头像",
    "zh": "玩家頭像",
    "en": "Player avatar",
    "pt": "Avatar do jogador"
  },
  "MX_EnableSound": {
    "cn": "开启声音",
    "zh": "開啟聲音",
    "en": "Enable sound",
    "pt": "Ativar som"
  },
  "MX_ShowBB": {
    "cn": "显示 BB",
    "zh": "顯示 BB",
    "en": "Show BB",
    "pt": "Mostrar BB"
  },
  "MX_ShowAmounts": {
    "cn": "显示金额",
    "zh": "顯示金額",
    "en": "Show amounts",
    "pt": "Mostrar valores"
  },
  "MX_UnableToStandUp": {
    "cn": "站起失败",
    "zh": "站起失敗",
    "en": "Unable to stand up",
    "pt": "Não foi possível levantar"
  },
  "MX_SelectPaymentWallet": {
    "cn": "选择支付钱包",
    "zh": "選擇支付錢包",
    "en": "Select payment wallet",
    "pt": "Selecionar carteira"
  },
  "MX_LoadingTimedOutTryAgain": {
    "cn": "资源加载超时，请重试",
    "zh": "資源載入逾時，請重試",
    "en": "Loading timed out. Try again.",
    "pt": "O carregamento expirou. Tente novamente."
  },
  "MX_TableResourcesFailedToLoadTryAgain": {
    "cn": "牌桌资源加载失败，请重试",
    "zh": "牌桌資源載入失敗，請重試",
    "en": "Table resources failed to load. Try again.",
    "pt": "Falha ao carregar a mesa. Tente novamente."
  },
  "MX_HoldEmRegularNoLimit": {
    "cn": "德州-普通-无限注",
    "zh": "德州－普通－無限注",
    "en": "Hold’em · Regular · No limit",
    "pt": "Hold’em · Normal · Sem limite"
  }
};
