using UnrealBuildTool;

public class SitecastTarget : TargetRules
{
    public SitecastTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Game;
        DefaultBuildSettings = BuildSettingsVersion.V8;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_9;
        ExtraModuleNames.Add("Sitecast");
    }
}
