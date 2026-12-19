/** Single entry point so the server (Phase 2) can do require('./src'). */
module.exports = {
  ...require('./ds/CircularLinkedList'),
  ...require('./ds/Queue'),
  ...require('./ds/Stack'),
  ...require('./ds/DynamicArray'),
  ...require('./engine/countRound'),
  ...require('./engine/slapJudge'),
  ...require('./engine/Room'),
  ...require('./engine/RoomManager'),
  constants: require('./engine/constants'),
};
