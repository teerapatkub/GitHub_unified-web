// Learner-facing server messages: shop.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'shop.itemsLoadFailed': { th: 'โหลดรายการร้านค้าไม่สำเร็จ', en: 'Failed to fetch shop items' },
  'shop.inventoryLoadFailed': { th: 'โหลดกระเป๋าไม่สำเร็จ', en: 'Failed to fetch inventory' },
  'shop.setsLoadFailed': { th: 'โหลดเซ็ตร้านค้าไม่สำเร็จ', en: 'Failed to fetch shop sets' },
  'shop.needSetKey': { th: 'ต้องระบุ userId และ setKey', en: 'userId and setKey are required' },
  'shop.setNotFound': { th: 'ไม่พบเซ็ตนี้ในร้านค้า', en: 'This set is not in the shop.' },
  'shop.setEmpty': { th: 'เซ็ตนี้ยังไม่มีของอยู่ข้างใน', en: 'This set has no items in it yet.' },
  'shop.setComplete': { th: 'คุณมีของในเซ็ตนี้ครบแล้ว', en: 'You already own every item in this set.' },
  'shop.notEnoughCoins': { th: 'เงินไม่พอ', en: 'Not enough coins.' },
  'shop.setBought': {
    th: 'ซื้อ {name} สำเร็จ! ได้ของ {count} ชิ้น',
    en: 'Bought {name}! You received {count} items.',
  },
  'shop.setBuyFailed': { th: 'ซื้อเซ็ตไม่สำเร็จ', en: 'Failed to purchase set' },
  'shop.itemNotFound': { th: 'ไม่พบไอเทม', en: 'Item not found' },
  'shop.alreadyOwned': { th: 'คุณมีไอเทมนี้อยู่แล้ว', en: 'You already own this item.' },
  'shop.itemBought': { th: 'ซื้อ {name} สำเร็จ!', en: 'Bought {name}!' },
  'shop.buyFailed': { th: 'ซื้อไอเทมไม่สำเร็จ', en: 'Failed to purchase item' },
  'shop.needItemId': { th: 'ต้องระบุ userId และ itemId', en: 'userId and itemId are required' },
  'shop.equipPictureFailed': { th: 'เลือกรูปโปรไฟล์ไม่สำเร็จ', en: 'Could not select the profile picture.' },
  'shop.badType': { th: 'ประเภทไม่ถูกต้อง', en: 'Invalid type' },
  'shop.itemNotOwned': { th: 'คุณไม่มีไอเทมนี้', en: 'You do not own this item.' },
  'shop.equipFailed': { th: 'ใส่ไอเทมไม่สำเร็จ', en: 'Failed to equip item' },
};
