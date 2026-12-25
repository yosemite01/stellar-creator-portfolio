module.exports = function (api) {
  api.cache(true);
  // babel-preset-expo adds the react-native-worklets (Reanimated 4) plugin itself.
  return {
    presets: ['babel-preset-expo'],
  };
};
