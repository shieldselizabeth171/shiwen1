// 在样式绘制前同步执行。第一次访问不读系统主题，默认浅色。
// 选定后的值存在 shiwen.theme，不写入文库登录记录。
(function () {
  var theme = "light";
  try {
    var stored = localStorage.getItem("shiwen.theme");
    if (stored === "dark" || stored === "light") theme = stored;
  } catch (error) {
    theme = "light";
  }
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
})();
