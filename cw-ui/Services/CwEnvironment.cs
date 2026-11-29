using CnCNetClient.Core;

namespace CwUi.Services;

/// <summary>插件运行时路径信息（由宿主在 Build 前注入）。</summary>
public sealed class CwEnvironment
{
    public CwEnvironment(string gameRoot, string pluginDirectory)
    {
        GameRoot = gameRoot;
        PluginDirectory = pluginDirectory;
    }

    /// <summary>安装根（Launcher/ClientApp/Resources/Plugins 所在目录）。</summary>
    public string GameRoot { get; }

    public string PluginDirectory { get; }

    /// <summary>插件内文件 → 客户端可加载的 http URL（由宿主 ContentUrl 注入）。</summary>
    public Func<string, string> AssetUrl { get; set; } = _ => string.Empty;

    /// <summary>安装根相对路径（客户端侧资源：Resources、ClientSettings.ini、version 等）。</summary>
    public string GamePath(params string[] parts) => Combine(GameRoot, parts);

    /// <summary>游戏内容根相对路径（新布局下为安装根\game，旧布局等于安装根；INI/Maps/RA2MD.ini 等）。</summary>
    public string GameContent(params string[] parts) => Combine(ProgramConstants.GamePath, parts);

    public string PluginPath(params string[] parts) => Combine(PluginDirectory, parts);

    private static string Combine(string root, string[] parts)
        => parts.Length == 0 ? root : Path.Combine(new[] { root }.Concat(parts).ToArray());
}
