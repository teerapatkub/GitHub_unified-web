// Learner-facing server messages: arcade.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'arcade.attackInvalid': { th: 'ไอเทมโจมตีไม่ถูกต้อง', en: 'That attack item is not valid.' },
  'arcade.roundTimeUp': { th: 'หมดเวลาของรอบนี้แล้ว', en: 'Time is up for this round.' },
  'arcade.taxServerPicks': {
    th: 'เซิร์ฟเวอร์เป็นผู้เลือกเป้าหมายที่มีเงินมากที่สุด',
    en: 'The server picks the target with the most cash.',
  },
  'arcade.aoeServerPicks': {
    th: 'เซิร์ฟเวอร์เป็นผู้เลือกเป้าหมายของไอเทมวงกว้าง',
    en: 'The server picks the targets of an area item.',
  },
  'arcade.targetGone': {
    th: 'เป้าหมายไม่อยู่ในแมตช์หรือถูกคัดออกแล้ว',
    en: 'The target is not in the match or has been eliminated.',
  },
  'arcade.targetBusy': {
    th: 'เป้าหมายกำลังติดเอฟเฟกต์ กรุณาเลือกคนอื่น',
    en: 'The target already has an effect. Please pick someone else.',
  },
  'arcade.itemRulesMissing': { th: 'ไม่พบกติกาของไอเทมนี้', en: 'The rules for this item were not found.' },
  'arcade.itemNotOwned': { th: 'คุณไม่มีไอเทมชิ้นนี้', en: 'You do not have this item.' },
  'arcade.itemTypingOnly': {
    th: 'ไอเทมนี้ใช้ได้เฉพาะรอบที่ต้องพิมพ์โค้ด รอบนี้ตอบด้วยการเลือก',
    en: 'This item only works in rounds where you type code. This round is answered by choosing.',
  },
  'arcade.itemSelfOnly': { th: 'ไอเทมนี้ใช้กับตนเองเท่านั้น', en: 'This item can only be used on yourself.' },
  'arcade.effectActive': { th: 'เอฟเฟกต์นี้กำลังทำงานอยู่', en: 'This effect is already active.' },
  'arcade.refreshForItems': {
    th: 'กรุณารีเฟรชเพื่อใช้ระบบไอเทมปัจจุบัน',
    en: 'Please refresh to use the current item system.',
  },
  'arcade.refreshForShop': {
    th: 'กรุณารีเฟรชเพื่อใช้ร้านค้าปัจจุบัน',
    en: 'Please refresh to use the current shop.',
  },
  'arcade.shopBadCommand': { th: 'ข้อมูลคำสั่งร้านค้าไม่ถูกต้อง', en: 'The shop command is not valid.' },
  'arcade.roomNotFound': { th: 'ไม่พบห้อง', en: 'Room not found.' },
  'arcade.roomPlayersOnly': { th: 'เฉพาะผู้เล่นในห้องเท่านั้น', en: 'Only players in the room can do this.' },
  'arcade.matchChanged': {
    th: 'แมตช์เปลี่ยนแล้ว กรุณารอข้อมูลล่าสุด',
    en: 'The match has changed. Please wait for the latest data.',
  },
  'arcade.notNow': { th: 'ทำรายการไม่ได้ในช่วงนี้', en: 'You cannot do this right now.' },
  'arcade.eliminated': { th: 'คุณตกรอบไปแล้ว', en: 'You have been eliminated.' },
  'arcade.requestReused': { th: 'หมายเลขคำสั่งนี้ถูกใช้แล้ว', en: 'This request number was already used.' },
  'arcade.phaseOver': { th: 'หมดเวลาของช่วงนี้แล้ว', en: 'Time is up for this phase.' },
  'arcade.alreadySubmittedRound': {
    th: 'ส่งคำตอบไปแล้วสำหรับรอบนี้',
    en: 'You have already submitted for this round.',
  },
  'arcade.shieldNotFound': { th: 'ไม่พบเกราะชิ้นนี้', en: 'That shield was not found.' },
  'arcade.offerGone': {
    th: 'ไอเทมนี้ไม่อยู่ในร้านหรือถูกซื้อแล้ว',
    en: 'This item is not in the shop or has already been bought.',
  },
  'arcade.notEnoughCash': { th: 'เงินไม่พอ', en: 'Not enough cash.' },
  'arcade.bagFull': { th: 'กระเป๋าเต็ม', en: 'Your bag is full.' },
  'arcade.oneAoe': { th: 'ถือไอเทมวงกว้างได้หนึ่งชิ้น', en: 'You can only hold one area item.' },
  'arcade.notEnoughForReroll': { th: 'เงินไม่พอสุ่มร้าน', en: 'Not enough cash to reroll the shop.' },
  'arcade.shopSaveFailed': {
    th: 'บันทึกร้านค้าไม่สำเร็จ กรุณาลองอีกครั้ง',
    en: 'Could not save the shop. Please try again.',
  },
  'arcade.badSubmission': {
    th: 'ข้อมูลแมตช์ รอบ หรือคำตอบไม่ถูกต้อง',
    en: 'The match, round or answer is not valid.',
  },
  'arcade.roundChanged': {
    th: 'รอบการแข่งขันเปลี่ยนแล้ว กรุณารอข้อมูลล่าสุด',
    en: 'The round has changed. Please wait for the latest data.',
  },
  'arcade.choiceNoDraft': {
    th: 'รอบนี้ตอบด้วยการเลือก ไม่มีโค้ดให้บันทึก',
    en: 'This round is answered by choosing, so there is no code to save.',
  },
  'arcade.pickOption': {
    th: 'กรุณาเลือกหนึ่งในตัวเลือกของรอบนี้',
    en: 'Please pick one of the options for this round.',
  },
  'arcade.submittedRound': {
    th: 'ส่งคำตอบสำหรับรอบนี้ไปแล้ว',
    en: 'You have already submitted an answer for this round.',
  },
  'arcade.badDraftRevision': { th: 'ลำดับฉบับร่างไม่ถูกต้อง', en: 'Invalid draft revision' },
  'arcade.draftChanged': {
    th: 'ฉบับร่างถูกแก้ไขจากอีกคำขอหนึ่ง กรุณาโหลดฉบับร่างที่บันทึกไว้ใหม่',
    en: 'Draft changed in another request. Reload the saved draft.',
  },
  'arcade.submitClosed': {
    th: 'หมดเวลาส่งคำตอบสำหรับรอบนี้แล้ว',
    en: 'Time is up for submitting this round.',
  },
  'arcade.answerSaveFailed': {
    th: 'บันทึกคำตอบไม่สำเร็จ กรุณาลองอีกครั้ง',
    en: 'Could not save your answer. Please try again.',
  },
  'arcade.needRoomAndHost': {
    th: 'กรุณาระบุชื่อห้องและชื่อผู้สร้างห้อง',
    en: 'Enter a room name and the host name.',
  },
  'arcade.badRoomNames': {
    th: 'ชื่อห้องหรือชื่อผู้สร้างห้องไม่ถูกต้อง',
    en: 'The room name or host name is not valid.',
  },
  'arcade.createFailed': {
    th: 'สร้างห้องไม่สำเร็จ กรุณาลองอีกครั้ง',
    en: 'Could not create the room. Please try again.',
  },
  'arcade.listFailed': { th: 'โหลดรายการห้องไม่สำเร็จ', en: 'Could not load the room list.' },
  'arcade.needCodeAndName': {
    th: 'กรุณาระบุรหัสห้องและชื่อผู้ใช้',
    en: 'Enter the room code and your name.',
  },
  'arcade.badUserName': { th: 'ชื่อผู้ใช้ไม่ถูกต้อง', en: 'That name is not valid.' },
  'arcade.joinRoomNotFound': { th: 'ไม่พบห้องแข่งขันที่ระบุ', en: 'The room you asked for was not found.' },
  'arcade.joinStarted': {
    th: 'ห้องนี้เริ่มการแข่งขันไปแล้ว ไม่สามารถเข้าร่วมได้',
    en: 'This room has already started its match and cannot be joined.',
  },
  'arcade.wrongRoomPassword': { th: 'รหัสผ่านเข้าห้องไม่ถูกต้อง', en: 'The room password is incorrect.' },
  'arcade.nameIsBot': {
    th: 'ชื่อนี้เป็นของบอทในห้องนี้ ให้หัวห้องนำบอทออกก่อน',
    en: 'This name belongs to a bot in this room. Ask the host to remove it first.',
  },
  'arcade.chooseStayFirst': {
    th: 'กรุณาเลือกอยู่ต่อจากหน้าผลการแข่งขันก่อนเข้าห้องเดิม',
    en: 'Choose to stay from the results page before rejoining the same room.',
  },
  'arcade.joinFull': { th: 'ห้องนี้มีผู้เล่นเต็มจำนวนแล้ว', en: 'This room is full.' },
  'arcade.joinFailed': {
    th: 'เข้าห้องไม่สำเร็จ กรุณาลองอีกครั้ง',
    en: 'Could not join the room. Please try again.',
  },
  'arcade.hostOnly': { th: 'สิทธิ์เฉพาะหัวห้องเท่านั้น', en: 'Only the room host can do this.' },
  'arcade.maxBelowOccupied': {
    th: 'ตอนนี้ในห้องมี {count} คน ตั้งจำนวนผู้เล่นสูงสุดต่ำกว่านี้ไม่ได้',
    en: 'There are {count} players in the room now, so the maximum cannot be set lower than that.',
  },
  'arcade.badRoundFormat': {
    th: 'รูปแบบห้องต้องเป็น "คลาสสิก" หรือ "ผสม"',
    en: 'The room format must be "Classic" or "Mixed".',
  },
  'arcade.settingsSaved': { th: 'อัปเดตการตั้งค่าห้องสำเร็จ', en: 'Room settings updated.' },
  'arcade.settingsFailed': {
    th: 'อัปเดตการตั้งค่าห้องไม่สำเร็จ กรุณาลองอีกครั้ง',
    en: 'Could not update the room settings. Please try again.',
  },
  'arcade.humansOnly': {
    th: 'เฉพาะสมาชิกที่เป็นผู้เล่นจริงเท่านั้นที่ส่งคำสั่งของผู้เล่นได้',
    en: 'Only human members can send player commands',
  },
  'arcade.addBotBeforeStart': {
    th: 'เพิ่มบอทได้ก่อนเริ่มการแข่งขันเท่านั้น',
    en: 'Bots can only be added before the match starts.',
  },
  'arcade.roomFull': { th: 'ห้องเต็มแล้ว', en: 'The room is full.' },
  'arcade.addBotFailed': {
    th: 'เพิ่มบอทไม่สำเร็จ กรุณาลองอีกครั้ง',
    en: 'Could not add the bot. Please try again.',
  },
  'arcade.alreadyStarted': {
    th: 'ห้องนี้เริ่มการแข่งขันแล้ว',
    en: 'This room has already started its match.',
  },
  'arcade.hostMustStay': {
    th: 'หัวห้องต้องเลือกอยู่ต่อก่อนเริ่มการแข่งขันใหม่',
    en: 'The host must choose to stay before a new match can start.',
  },
  'arcade.needTwoPlayers': { th: 'ต้องมีผู้เล่นอย่างน้อย 2 คน', en: 'At least 2 players are needed.' },
  'arcade.matchStarted': { th: 'เริ่มการแข่งขันแล้ว!', en: 'The match has started!' },
  'arcade.actionFailed': {
    th: 'ดำเนินการไม่สำเร็จ กรุณาลองอีกครั้ง',
    en: 'That did not work. Please try again.',
  },
  'arcade.spectateEliminatedOnly': {
    th: 'ดูสถานะผู้รอดได้เฉพาะผู้เล่นที่ตกรอบแล้ว',
    en: 'Only eliminated players can view the survivors.',
  },
  'arcade.spectateLoadFailed': { th: 'โหลดสถานะผู้รอดไม่สำเร็จ', en: 'Could not load the survivor view.' },
  'arcade.badGuess': { th: 'ข้อมูลการทายไม่ถูกต้อง', en: 'The guess is not valid.' },
  'arcade.guessEliminatedOnly': {
    th: 'ทายได้เฉพาะผู้เล่นที่ตกรอบแล้ว',
    en: 'Only eliminated players can guess.',
  },
  'arcade.guessClosed': {
    th: 'ปิดการทายแล้ว เพราะเข้ารอบชิงแล้ว',
    en: 'Guessing is closed because the final round has started.',
  },
  'arcade.guessActiveOnly': {
    th: 'ทายได้เฉพาะผู้เล่นที่ยังอยู่ในแมตช์',
    en: 'You can only guess a player who is still in the match.',
  },
  'arcade.alreadyGuessed': { th: 'ทายไปแล้วในแมตช์นี้', en: 'You have already guessed in this match.' },
  'arcade.guessSaveFailed': { th: 'บันทึกการทายไม่สำเร็จ', en: 'Could not save your guess.' },
  'arcade.cheerEliminatedOnly': {
    th: 'เชียร์ได้เฉพาะผู้เล่นที่ตกรอบแล้ว',
    en: 'Only eliminated players can cheer.',
  },
  'arcade.badEmoji': { th: 'อีโมจิไม่ถูกต้อง', en: 'That emoji is not valid.' },
  'arcade.cheerTooFast': {
    th: 'เชียร์ถี่เกินไป รอสักครู่',
    en: 'You are cheering too often. Please wait a moment.',
  },
  'arcade.cheerFailed': { th: 'ส่งเชียร์ไม่สำเร็จ', en: 'Could not send your cheer.' },
  'arcade.transferHumansOnly': {
    th: 'โอนตำแหน่งหัวห้องได้เฉพาะผู้เล่นจริงในห้อง',
    en: 'The host can only be handed to a real player in the room.',
  },
  'arcade.hostTransferred': {
    th: 'โอนตำแหน่งหัวห้องให้คุณ {name} เรียบร้อยแล้ว',
    en: 'Host handed over to {name}.',
  },
  'arcade.hostUseLeave': {
    th: 'หัวห้องต้องใช้คำสั่งออกจากห้องสำหรับตนเอง',
    en: 'The host has to use the leave command for themselves.',
  },
  'arcade.kickDuringMatch': {
    th: 'เตะผู้เล่นได้เฉพาะตอนที่ยังไม่เริ่มแข่งหรือจบแมตช์แล้ว',
    en: 'Players can only be removed before or after a match.',
  },
  'arcade.kickNotFound': { th: 'ไม่พบผู้เล่นในห้องนี้', en: 'That player is not in this room.' },
  'arcade.kicked': { th: 'เตะผู้เล่น {name} ออกจากห้องแล้ว', en: '{name} was removed from the room.' },
  'arcade.left': { th: 'ออกจากห้องเรียบร้อยแล้ว', en: 'You have left the room.' },
  'arcade.badFinishChoice': { th: 'ตัวเลือกหลังจบแมตช์ไม่ถูกต้อง', en: 'Invalid finish choice' },
  'arcade.matchNotOver': { th: 'การแข่งขันยังไม่จบ', en: 'The match is not over yet.' },
  'arcade.stayRoomFull': {
    th: 'ห้องเต็มแล้ว ไม่สามารถเลือกอยู่ต่อได้',
    en: 'The room is full, so you cannot choose to stay.',
  },
  'arcade.matchRoomNotFound': { th: 'ไม่พบห้องแข่งขัน', en: 'Match room not found.' },
  'arcade.matchPlayersOnly': {
    th: 'เฉพาะผู้เล่นในแมตช์นี้เท่านั้น',
    en: 'Only players in this match can do this.',
  },
  'arcade.notInRound': { th: 'ตอนนี้ไม่ได้อยู่ในรอบแข่ง', en: 'There is no round in progress right now.' },
  'arcade.roundLoadFailed': { th: 'โหลดข้อมูลรอบไม่สำเร็จ', en: 'Could not load the round.' },
  'arcade.needViewer': { th: 'ต้องระบุผู้ขอดู', en: 'Say who is asking to view.' },
  'arcade.viewerNotFound': { th: 'ไม่พบผู้ขอดูในห้องนี้', en: 'The viewer is not in this room.' },
  'arcade.playerNotInRoom': { th: 'ไม่พบผู้เล่นคนนี้ในห้อง', en: 'That player is not in this room.' },
  'arcade.codeAfterSubmit': {
    th: 'ดูโค้ดของผู้เล่นคนอื่นได้หลังจากส่งคำตอบแล้วเท่านั้น',
    en: 'You can only view other players\' code after you have submitted your answer.',
  },
  'arcade.historyOwnOnly': {
    th: 'ดูประวัติโค้ดได้เฉพาะบัญชีของคุณ',
    en: 'You can only view the code history of your own account.',
  },
  'arcade.needPlayerName': { th: 'ต้องระบุชื่อผู้เล่น', en: 'Player name is required.' },
  'arcade.badRoundId': { th: 'รหัสรอบไม่ถูกต้อง', en: 'Invalid round id.' },
  'arcade.roundNotFound': { th: 'ไม่พบรอบนี้', en: 'Round not found.' },
  'arcade.adviceAfterMatch': {
    th: 'ดูคำแนะนำได้หลังจบแมตช์',
    en: 'Advice is available after the match ends.',
  },
  'arcade.adviceLoadFailed': { th: 'โหลดคำแนะนำไม่สำเร็จ', en: 'Could not load the advice.' },
  'arcade.unavailable': {
    th: 'ระบบ Arcade ยังใช้งานไม่ได้ จนกว่าการย้ายฐานข้อมูลจะสำเร็จ',
    en: 'Arcade is unavailable until its database migration succeeds.',
  },
  'arcade.tasksLoadFailed': { th: 'โหลดโจทย์ Arcade ไม่สำเร็จ', en: 'Could not load the Arcade problems.' },
  'arcade.evaluateGone': {
    th: 'ใช้การส่งคำตอบของแมตช์ปัจจุบันแทน',
    en: 'Use your current match\'s answer submission instead.',
  },
};
