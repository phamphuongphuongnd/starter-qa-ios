module.exports = function (api) {
  api.cache(true);
  return {
    // babel-preset-expo adds the react-native-worklets plugin (Reanimated 4, Skia, VisionCamera frame processors).
    presets: ['babel-preset-expo'],
    // Drizzle migrations (drizzle/*.sql) are bundled as strings.
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};
