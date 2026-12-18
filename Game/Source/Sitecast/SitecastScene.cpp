#include "SitecastScene.h"

#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/VolumetricCloudComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/DirectionalLight.h"
#include "Engine/ExponentialHeightFog.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/SkyLight.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/PlatformTime.h"
#include "Materials/MaterialInterface.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "ProceduralMeshComponent.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

// ------------------------------------------------------------------ game mode
ASitecastMode::ASitecastMode()
{
    DefaultPawnClass = nullptr;
}

void ASitecastMode::StartPlay()
{
    Super::StartPlay();
    GetWorld()->SpawnActor<ASitecastScene>();
}

#include "Runtime/Launch/Resources/Version.h"
static constexpr bool bFlipWinding = false;  // checked on 5.9: the authored winding is still right

// ------------------------------------------------------------------ helpers
static const FLinearColor Amber(0.97f, 0.55f, 0.06f);
static const FLinearColor Cyan(0.62f, 0.42f, 0.98f);  // selection: violet, distinct from status amber/red/green
static const FLinearColor Red(0.86f, 0.16f, 0.16f);
static const FLinearColor Green(0.16f, 0.68f, 0.38f);
static const FLinearColor GhostTint(0.72f, 0.73f, 0.76f);  // planned work: neutral ghost

static FColor ToVertex(const FLinearColor& Srgb, float Alpha)
{
    // vertex colours are read as linear values in the material
    const FLinearColor Lin = FLinearColor::FromSRGBColor(Srgb.ToFColor(false));
    FColor C = FLinearColor(Lin.R, Lin.G, Lin.B, Alpha).QuantizeRound();
    return C;
}

static FLinearColor Mix(const FLinearColor& A, const FLinearColor& B, float T)
{
    return FLinearColor(FMath::Lerp(A.R, B.R, T), FMath::Lerp(A.G, B.G, T), FMath::Lerp(A.B, B.B, T), 1);
}

int32 ASitecastScene::DayOf(const FString& Iso)
{
    FDateTime D;
    if (Iso.Len() >= 10 && FDateTime::ParseIso8601(*Iso.Left(10), D))
    {
        return (D - FDateTime(2000, 1, 1)).GetDays();
    }
    return 0;
}

// ------------------------------------------------------------------ actor
ASitecastScene::ASitecastScene()
{
    PrimaryActorTick.bCanEverTick = true;
    Mesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("Model"));
    RootComponent = Mesh;
    Mesh->bUseAsyncCooking = true;
    Mesh->SetCastShadow(true);
    Ground = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("Ground"));
    Ground->SetupAttachment(Mesh);
    static ConstructorHelpers::FObjectFinder<UMaterialInterface> MatteFinder(TEXT("/Game/Sitecast/M_Matte.M_Matte"));
    static ConstructorHelpers::FObjectFinder<UMaterialInterface> MetalFinder(TEXT("/Game/Sitecast/M_Metal.M_Metal"));
    Matte = MatteFinder.Object;
    Metal = MetalFinder.Object;
    static ConstructorHelpers::FObjectFinder<UStaticMesh> CubeF(TEXT("/Engine/BasicShapes/Cube.Cube"));
    static ConstructorHelpers::FObjectFinder<UStaticMesh> CylF(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
    static ConstructorHelpers::FObjectFinder<UStaticMesh> SphF(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
    static ConstructorHelpers::FObjectFinder<UStaticMesh> ConeF(TEXT("/Engine/BasicShapes/Cone.Cone"));
    static ConstructorHelpers::FObjectFinder<UMaterialInterface> SiteF(TEXT("/Game/Sitecast/M_Site.M_Site"));
    static ConstructorHelpers::FObjectFinder<UMaterialInterface> CloudF(TEXT("/Engine/EngineSky/VolumetricClouds/m_SimpleVolumetricCloud_Inst.m_SimpleVolumetricCloud_Inst"));
    Shapes = { CubeF.Object, CylF.Object, SphF.Object, ConeF.Object };
    SiteMat = SiteF.Object;
    CloudMat = CloudF.Object;
    DiscColours = {
        FLinearColor(0.55f, 0.50f, 0.85f), // Architectural
        FLinearColor(0.62f, 0.62f, 0.60f), // Civil
        FLinearColor(0.95f, 0.78f, 0.25f), // Electrical
        FLinearColor(0.20f, 0.62f, 0.90f), // Mechanical
        FLinearColor(0.93f, 0.48f, 0.20f), // Piping
        FLinearColor(0.30f, 0.75f, 0.55f), // Structural steel
        FLinearColor(0.80f, 0.80f, 0.80f), FLinearColor(0.70f, 0.70f, 0.70f) };
}

void ASitecastScene::BeginPlay()
{
    Super::BeginPlay();
    // projects live outside the package; Start.ps1 passes the folder
    FString Root;
    if (FParse::Value(FCommandLine::Get(), TEXT("SitecastProjects="), Root)) ProjectsRoot = Root;
    BuildEnvironment();
    MakeSiteComponents();
    BuildBridge();

    Camera = GetWorld()->SpawnActor<ACameraActor>();
    Camera->GetCameraComponent()->SetFieldOfView(55);  // 5.9 honours the camera FOV (5.8 did not); 55 matches the framing tuned on 5.8
    Camera->GetCameraComponent()->bConstrainAspectRatio = false;
    if (APlayerController* PC = GetWorld()->GetFirstPlayerController())
    {
        PC->bAutoManageActiveCameraTarget = false;
        PC->SetViewTarget(Camera);
        PC->bShowMouseCursor = true;
        PC->bEnableClickEvents = false;
        FInputModeGameAndUI InputMode;
        InputMode.SetHideCursorDuringCapture(false);
        InputMode.SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock);
        PC->SetInputMode(InputMode);
    }
    if (APlayerController* PC = GetWorld()->GetFirstPlayerController()) PC->ConsoleCommand(TEXT("t.MaxFPS 60"));
    Send(TEXT("{\"t\":\"ready\"}"));
}

void ASitecastScene::LoadProject(const FString& Id)
{
    // ids are generated by the app: letters, digits and dashes only
    bool bValid = !Id.IsEmpty() && Id.Len() < 64;
    for (TCHAR Ch : Id) bValid &= FChar::IsAlnum(Ch) || Ch == '-' || Ch == '_';
    const FString Dir = Id == TEXT("builtin") || ProjectsRoot.IsEmpty() || !bValid
        ? FPaths::ProjectContentDir() / TEXT("SitecastData") : ProjectsRoot / Id / TEXT("viewer");

    Elements.Reset(); Acts.Reset(); Sections.Reset(); SrcPos.Reset();
    Bounds = FBox(ForceInit);
    Selected = FocusAct = INDEX_NONE; Highlight.Reset(); HiddenAreas.Reset(); HiddenDiscs.Reset();
    Mesh->ClearAllMeshSections(); Ground->ClearAllMeshSections();
    const bool bOk = Load(Dir);
    if (bOk)
    {
        BuildMesh();
        BuildSite();
        PlanKey = 0; LastPlan = -10;
        Home();
        Pivot = PivotGoal; Yaw = YawGoal; Pitch = PitchGoal; Dist = DistGoal;
        bRecolour = true;
        Recolour();
    }
    else
    {
        Elements.Reset(); Acts.Reset(); Sections.Reset(); SrcPos.Reset();
        UE_LOG(LogTemp, Error, TEXT("Sitecast: could not load %s"), *Dir);
    }
    Loaded = bOk ? Id : FString();
    Send(FString::Printf(TEXT("{\"t\":\"loaded\",\"id\":\"%s\",\"ok\":%s,\"elements\":%d}"), bValid ? *Id : TEXT(""), bOk ? TEXT("true") : TEXT("false"), Elements.Num()));
}

bool ASitecastScene::Load(const FString& Dir)
{
    FString Json;
    TArray<uint8> Bin;
    if (!FFileHelper::LoadFileToString(Json, *(Dir / TEXT("model.json"))) || !FFileHelper::LoadFileToArray(Bin, *(Dir / TEXT("scene.bin"))))
    {
        return false;
    }
    TSharedPtr<FJsonObject> Root;
    if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), Root) || !Root.IsValid())
    {
        return false;
    }
    for (const TSharedPtr<FJsonValue>& V : Root->GetArrayField(TEXT("activities")))
    {
        const TSharedPtr<FJsonObject> O = V->AsObject();
        FScActivity A;
        A.Code = O->GetStringField(TEXT("code"));
        A.BS = DayOf(O->GetStringField(TEXT("bs"))); A.BF = DayOf(O->GetStringField(TEXT("bf")));
        A.CS = DayOf(O->GetStringField(TEXT("cs"))); A.CF = DayOf(O->GetStringField(TEXT("cf")));
        A.bCrit = O->GetBoolField(TEXT("crit"));
        Acts.Add(A);
    }
    DataDay = Day = DayOf(Root->GetStringField(TEXT("dataDate")));
    for (const TSharedPtr<FJsonValue>& V : Root->GetArrayField(TEXT("elements")))
    {
        const TSharedPtr<FJsonObject> O = V->AsObject();
        FScElement E;
        E.Act = (int32)O->GetNumberField(TEXT("a"));
        const TArray<TSharedPtr<FJsonValue>>& C = O->GetArrayField(TEXT("c"));
        E.Base = FLinearColor(C[0]->AsNumber(), C[1]->AsNumber(), C[2]->AsNumber());
        {   // calm the model colours: 70% toward their own grey, so steel-blue reads as steel and accents stay muted
            const float L = 0.30f * E.Base.R + 0.59f * E.Base.G + 0.11f * E.Base.B;
            E.Base = Mix(E.Base, FLinearColor(L, L, L), 0.7f);
        }
        E.Rev = (uint8)O->GetNumberField(TEXT("r"));
        E.Disc = (uint8)O->GetNumberField(TEXT("d"));
        E.Area = (uint8)O->GetNumberField(TEXT("ar"));
        E.bMetal = O->GetNumberField(TEXT("m")) > 0;
        const TArray<TSharedPtr<FJsonValue>>& B = O->GetArrayField(TEXT("b"));
        E.Box = FBox(FVector(B[0]->AsNumber(), B[1]->AsNumber(), B[2]->AsNumber()), FVector(B[3]->AsNumber(), B[4]->AsNumber(), B[5]->AsNumber()));
        Bounds += E.Box;
        Elements.Add(E);
    }
    // scene.bin: 'SCN1', count, vertex count, (first, count) per element, positions, normals
    if (Bin.Num() < 12 || FMemory::Memcmp(Bin.GetData(), "SCN1", 4) != 0)
    {
        return false;
    }
    const uint32* Head = reinterpret_cast<const uint32*>(Bin.GetData() + 4);
    const int32 Count = Head[0], NumV = Head[1];
    if (Count != Elements.Num())
    {
        return false;
    }
    const uint32* Recs = Head + 2;
    const FVector3f* P = reinterpret_cast<const FVector3f*>(Recs + Count * 2);
    const FVector3f* N = P + NumV;
    SrcPos.SetNumUninitialized(NumV);
    FMemory::Memcpy(SrcPos.GetData(), P, NumV * sizeof(FVector3f));

    // one mesh section per (area, finish) keeps updates local and draw calls few
    TMap<int32, int32> SectionOf;
    for (int32 i = 0; i < Count; ++i)
    {
        FScElement& E = Elements[i];
        E.Src = Recs[i * 2];
        const int32 Num = Recs[i * 2 + 1];
        const int32 Key = E.Area * 2 + (E.bMetal ? 1 : 0);
        int32* S = SectionOf.Find(Key);
        if (!S)
        {
            S = &SectionOf.Add(Key, Sections.AddDefaulted());
        }
        FScSection& Sec = Sections[*S];
        E.Section = *S;
        E.First = Sec.Pos.Num();
        E.Count = Num;
        for (int32 v = 0; v < Num; ++v)
        {
            Sec.Pos.Add(FVector(P[E.Src + v]));
            Sec.Nrm.Add(FVector(N[E.Src + v]));
            // the front-face rule for procedural meshes flipped between 5.8 and 5.9
            Sec.Idx.Add(E.First + (bFlipWinding && v % 3 ? 3 - v % 3 : v % 3) + v / 3 * 3);
        }
        Sec.Col.AddZeroed(Num);
        Sec.Elements.Add(i);
    }
    return true;
}

void ASitecastScene::BuildMesh()
{
    const TArray<FVector2D> NoUV;
    const TArray<FProcMeshTangent> NoTangents;
    for (int32 s = 0; s < Sections.Num(); ++s)
    {
        FScSection& Sec = Sections[s];
        Mesh->CreateMeshSection(s, Sec.Pos, Sec.Idx, Sec.Nrm, NoUV, Sec.Col, NoTangents, false);
        const bool bMetal = Elements[Sec.Elements[0]].bMetal;
        if (UMaterialInterface* M = bMetal ? Metal : Matte)
        {
            Mesh->SetMaterial(s, M);
        }
    }
    // ground: a wide field and a paved plant pad
    TArray<FVector> GP, GN;
    TArray<int32> GI;
    TArray<FColor> GC;
    auto Quad = [&](const FBox2D& R, float Z, const FLinearColor& Col)
    {
        const int32 B = GP.Num();
        GP.Append({ FVector(R.Min.X, R.Min.Y, Z), FVector(R.Max.X, R.Min.Y, Z), FVector(R.Max.X, R.Max.Y, Z), FVector(R.Min.X, R.Max.Y, Z) });
        for (int32 k = 0; k < 4; ++k) { GN.Add(FVector::UpVector); GC.Add(ToVertex(Col, 1)); }
        GI.Append({ B, B + 2, B + 1, B, B + 3, B + 2, B, B + 1, B + 2, B, B + 2, B + 3 });  // both sides: never culled
    };
    const FVector C = Bounds.GetCenter();
    const FVector E = Bounds.GetExtent();
    // grade: zero when the model spans it (piles and basements go below), else the model's base
    const double Grade = (Bounds.Min.Z < 0 && Bounds.Max.Z > 0) ? 0.0 : Bounds.Min.Z;
    Quad(FBox2D(FVector2D(C.X - 400000, C.Y - 400000), FVector2D(C.X + 400000, C.Y + 400000)), Grade - 40, FLinearColor(0.33f, 0.40f, 0.26f));
    Quad(FBox2D(FVector2D(C.X - E.X - 1500, C.Y - E.Y * 0.62f - 1500), FVector2D(C.X + E.X + 1500, C.Y + E.Y * 0.62f + 1500)), Grade - 25, FLinearColor(0.47f, 0.47f, 0.46f));
    Ground->CreateMeshSection(0, GP, GI, GN, TArray<FVector2D>(), GC, TArray<FProcMeshTangent>(), false);
    if (Matte) Ground->SetMaterial(0, Matte);
    Ground->MarkRenderStateDirty();  // sections made after startup need a render refresh (5.8+)
    Mesh->MarkRenderStateDirty();
}

void ASitecastScene::BuildEnvironment()
{
    UWorld* W = GetWorld();
    // components are configured before registration, so the renderer sees them as movable from the start
    UDirectionalLightComponent* L = NewObject<UDirectionalLightComponent>(this, TEXT("Sun"));
    L->SetMobility(EComponentMobility::Movable);
    L->SetWorldRotation(FRotator(-38, -8, 0));
    L->Intensity = 10.0f * 32.0f;
    L->bAtmosphereSunLight = true;
    L->LightSourceAngle = 1.2f;
    L->DynamicShadowDistanceMovableLight = 60000;
    L->SetupAttachment(GetRootComponent());
    L->SetUsingAbsoluteRotation(true);
    L->RegisterComponent();
    AddInstanceComponent(L);

    USkyAtmosphereComponent* Atmos = NewObject<USkyAtmosphereComponent>(this, TEXT("Atmosphere"));
    Atmos->SetupAttachment(GetRootComponent());
    Atmos->RegisterComponent();
    AddInstanceComponent(Atmos);

    USkyLightComponent* SL = NewObject<USkyLightComponent>(this, TEXT("SkyLight"));
    SL->SetMobility(EComponentMobility::Movable);
    SL->bRealTimeCapture = true;
    SL->SourceType = SLS_CapturedScene;
    SL->Intensity = 2.2f;  // 5.9 lights shaded faces darker than 5.8 did
    SL->SetLightColor(FLinearColor(1.0f, 0.84f, 0.66f));  // cancels the blue sky capture so grey materials stay grey
    SL->SetupAttachment(GetRootComponent());
    SL->RegisterComponent();
    AddInstanceComponent(SL);

    if (CloudMat)
    {
        UVolumetricCloudComponent* VC = NewObject<UVolumetricCloudComponent>(this, TEXT("Clouds"));
        VC->SetMaterial(CloudMat);
        VC->SetupAttachment(GetRootComponent());
        VC->RegisterComponent();
        AddInstanceComponent(VC);
    }

    UExponentialHeightFogComponent* F = NewObject<UExponentialHeightFogComponent>(this, TEXT("Fog"));
    F->FogDensity = 0.0012f;
    F->FogHeightFalloff = 0.2f;
    F->FogInscatteringLuminance = FLinearColor(0.70f, 0.71f, 0.73f);  // default is blue; neutral keeps grey steel grey
    F->StartDistance = 40000;
    F->SetupAttachment(GetRootComponent());
    F->RegisterComponent();
    AddInstanceComponent(F);

    APostProcessVolume* PP = W->SpawnActor<APostProcessVolume>();
    PP->bUnbound = true;
    FPostProcessSettings& S = PP->Settings;
    S.bOverride_AutoExposureMinBrightness = S.bOverride_AutoExposureMaxBrightness = true;
    S.AutoExposureMinBrightness = 4.0f;   // EV100, fixed: steady exposure, no pumping while orbiting
    S.AutoExposureMaxBrightness = 4.0f;
    S.bOverride_AmbientOcclusionIntensity = true; S.AmbientOcclusionIntensity = 0.65f;
    S.bOverride_AmbientOcclusionRadius = true; S.AmbientOcclusionRadius = 160;
    S.bOverride_BloomIntensity = true; S.BloomIntensity = 0.25f;
    S.bOverride_VignetteIntensity = true; S.VignetteIntensity = 0.25f;
    S.bOverride_ColorSaturation = true; S.ColorSaturation = FVector4(1.04f, 1.04f, 1.04f, 1);
}

// ------------------------------------------------------------------ Pixel Streaming bridge (reflection: the component is engine-internal)
void ASitecastScene::BuildBridge()
{
    UClass* C = LoadClass<UActorComponent>(nullptr, TEXT("/Script/PixelStreaming2.PixelStreaming2Input"));
    if (!C)
    {
        UE_LOG(LogTemp, Warning, TEXT("Sitecast: PixelStreaming2Input not found; browser UI disabled"));
        return;
    }
    Bridge = NewObject<UActorComponent>(this, C, TEXT("UIBridge"));
    AddInstanceComponent(Bridge);
    Bridge->RegisterComponent();
    if (FMulticastDelegateProperty* P = CastField<FMulticastDelegateProperty>(C->FindPropertyByName(TEXT("OnInputEvent"))))
    {
        FScriptDelegate D;
        D.BindUFunction(this, GET_FUNCTION_NAME_CHECKED(ASitecastScene, OnUI));
        P->AddDelegate(D, Bridge);
    }
}

void ASitecastScene::Send(const FString& Json)
{
    if (!Bridge) return;
    if (UFunction* F = Bridge->FindFunction(TEXT("SendPixelStreaming2Response")))
    {
        struct { FString Descriptor; } Parms{ Json };
        Bridge->ProcessEvent(F, &Parms);
    }
}

void ASitecastScene::OnUI(const FString& Descriptor)
{
    TSharedPtr<FJsonObject> O;
    if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Descriptor), O) || !O.IsValid()) return;
    const FString T = O->GetStringField(TEXT("t"));
    if (T == TEXT("load"))
    {
        const FString Id = O->GetStringField(TEXT("id"));
        if (Id != Loaded || (O->HasField(TEXT("force")) && O->GetBoolField(TEXT("force")))) LoadProject(Id);
        else Send(FString::Printf(TEXT("{\"t\":\"loaded\",\"id\":\"%s\",\"ok\":true,\"elements\":%d}"), *Id, Elements.Num()));
        return;
    }
    if (Elements.Num() == 0) return;
    if (T == TEXT("date"))
    {
        Day = DayOf(O->GetStringField(TEXT("d")));
        bRecolour = true;
    }
    else if (T == TEXT("mode"))
    {
        Mode = O->GetStringField(TEXT("m"));
        bRecolour = true;
    }
    else if (T == TEXT("site"))
    {
        ShowSite(O->GetBoolField(TEXT("on")));
    }
    else if (T == TEXT("ghost"))
    {
        bGhost = O->GetBoolField(TEXT("on"));
        bRecolour = true;
    }
    else if (T == TEXT("filter"))
    {
        HiddenAreas.Reset(); HiddenDiscs.Reset();
        for (const TSharedPtr<FJsonValue>& V : O->GetArrayField(TEXT("areas"))) HiddenAreas.Add((int32)V->AsNumber());
        for (const TSharedPtr<FJsonValue>& V : O->GetArrayField(TEXT("discs"))) HiddenDiscs.Add((int32)V->AsNumber());
        bRecolour = true;
    }
    else if (T == TEXT("select"))
    {
        Selected = (int32)O->GetNumberField(TEXT("i"));
        Highlight.Reset();
        if (Elements.IsValidIndex(Selected) && O->HasField(TEXT("frame")) && O->GetBoolField(TEXT("frame")))
        {
            FrameBox(Elements[Selected].Box.ExpandBy(800));
        }
        bRecolour = true;
    }
    else if (T == TEXT("activity"))
    {
        FocusAct = (int32)O->GetNumberField(TEXT("a"));
        Highlight.Reset();
        Selected = INDEX_NONE;
        FBox Box(ForceInit);
        for (int32 i = 0; i < Elements.Num(); ++i)
        {
            if (Elements[i].Act == FocusAct && FocusAct >= 0) { Highlight.Add(i); Box += Elements[i].Box; }
        }
        if (Box.IsValid && O->HasField(TEXT("frame")) && O->GetBoolField(TEXT("frame"))) FrameBox(Box.ExpandBy(1500));
        bRecolour = true;
    }
    else if (T == TEXT("elements"))  // highlight a set (search results, revision changes)
    {
        Highlight.Reset(); Selected = INDEX_NONE; FocusAct = INDEX_NONE;
        FBox Box(ForceInit);
        for (const TSharedPtr<FJsonValue>& V : O->GetArrayField(TEXT("ids")))
        {
            const int32 i = (int32)V->AsNumber();
            if (Elements.IsValidIndex(i)) { Highlight.Add(i); Box += Elements[i].Box; }
        }
        if (Box.IsValid && O->HasField(TEXT("frame")) && O->GetBoolField(TEXT("frame"))) FrameBox(Box.ExpandBy(1500));
        bRecolour = true;
    }
    else if (T == TEXT("frame"))  // fly to a set without changing colours
    {
        FBox Box(ForceInit);
        for (const TSharedPtr<FJsonValue>& V : O->GetArrayField(TEXT("ids")))
        {
            const int32 i = (int32)V->AsNumber();
            if (Elements.IsValidIndex(i)) Box += Elements[i].Box;
        }
        if (Box.IsValid) FrameBox(Box.ExpandBy(2500));
    }
    else if (T == TEXT("clear"))
    {
        Highlight.Reset(); Selected = INDEX_NONE; FocusAct = INDEX_NONE; bRecolour = true;
    }
    else if (T == TEXT("view"))
    {
        const FString V = O->GetStringField(TEXT("v"));
        if (V == TEXT("home")) Home();
        else if (V == TEXT("top")) { PivotGoal = Bounds.GetCenter(); PitchGoal = -89; YawGoal = -90; DistGoal = Bounds.GetSize().X * 1.5; }
        else if (V == TEXT("east")) { PitchGoal = -14; YawGoal = 180; }
        else if (V == TEXT("south")) { PitchGoal = -14; YawGoal = 90; }
        else if (V == TEXT("area"))
        {
            const int32 A = (int32)O->GetNumberField(TEXT("a"));
            FBox Box(ForceInit);
            for (const FScElement& E : Elements) if (E.Area == A) Box += E.Box;
            if (Box.IsValid) FrameBox(Box.ExpandBy(1200));
        }
    }
#if !UE_BUILD_SHIPPING
    else if (T == TEXT("cmd"))  // development builds only: tune rendering from the browser console
    {
        if (APlayerController* PC = GetWorld()->GetFirstPlayerController()) PC->ConsoleCommand(O->GetStringField(TEXT("c")));
    }
#endif
    else if (T == TEXT("cam"))  // exact camera: yaw, pitch, distance (m), optional target (m); used for scripted shots
    {
        YawGoal = O->GetNumberField(TEXT("yaw"));
        PitchGoal = FMath::Clamp(O->GetNumberField(TEXT("pitch")), -89.0, -3.0);
        DistGoal = O->GetNumberField(TEXT("dist")) * 100;
        if (O->HasField(TEXT("x")))
        {
            PivotGoal = FVector(O->GetNumberField(TEXT("x")), O->GetNumberField(TEXT("y")), O->GetNumberField(TEXT("z"))) * 100;
        }
        if (O->HasField(TEXT("snap")) && O->GetBoolField(TEXT("snap"))) { Pivot = PivotGoal; Yaw = YawGoal; Pitch = PitchGoal; Dist = DistGoal; }
    }
    else if (T == TEXT("orbit"))
    {
        YawGoal += O->GetNumberField(TEXT("dy"));
    }
}

// ------------------------------------------------------------------ colour by date and mode
FColor ASitecastScene::ColourFor(const FScElement& E) const
{
    if (HiddenAreas.Contains(E.Area) || HiddenDiscs.Contains(E.Disc)) return FColor(0, 0, 0, 0);
    const int32 Index = UE_PTRDIFF_TO_INT32(&E - Elements.GetData());
    const bool bHi = Index == Selected || Highlight.Contains(Index);
    if (Mode == TEXT("revision"))
    {
        if (bHi) return ToVertex(Cyan, 1);
        switch (E.Rev)
        {
        case 1: return ToVertex(Green, 1);
        case 2: return ToVertex(Red, 1);
        case 3: return ToVertex(Amber, 1);
        default: return ToVertex(Mix(E.Base, FLinearColor(0.66f, 0.67f, 0.69f), 0.6f), 0.38f);
        }
    }
    if (E.Rev == 1) return FColor(0, 0, 0, 0);  // added in the next revision: not part of the current model
    FLinearColor C = E.Base;
    float A = 1;
    bool bFuture = false, bActive = false;
    const FScActivity* Act = Acts.IsValidIndex(E.Act) ? &Acts[E.Act] : nullptr;
    if (Act)
    {
        if (Day < Act->CS) bFuture = true;
        else if (Day <= Act->CF) bActive = true;
    }
    if (bFuture)
    {
        if (!bGhost && !bHi) return FColor(0, 0, 0, 0);
        C = Mix(E.Base, GhostTint, 0.8f);
        A = bHi ? 0.6f : 0.3f;
    }
    if (Mode == TEXT("status"))
    {
        if (bActive) C = Amber;
    }
    else if (Mode == TEXT("critical"))
    {
        C = (Act && Act->bCrit) ? Red : Mix(E.Base, FLinearColor(0.82f, 0.84f, 0.86f), 0.65f);
        if (bFuture) C = Mix(C, GhostTint, 0.5f);
    }
    else if (Mode == TEXT("discipline"))
    {
        C = DiscColours.Num() ? DiscColours[E.Disc % DiscColours.Num()] : E.Base;
        if (bFuture) C = Mix(C, GhostTint, 0.5f);
    }
    else if (Mode == TEXT("variance"))
    {
        if (Act && !bFuture)
        {
            const int32 Var = Act->CF - Act->BF;
            C = Var > 5 ? Red : Var < -5 ? Green : Mix(E.Base, FLinearColor(0.85f, 0.87f, 0.9f), 0.5f);
        }
    }
    if (bHi) { C = Cyan; A = FMath::Max(A, 0.55f); }
    return ToVertex(C, A);
}

void ASitecastScene::Recolour()
{
    for (FScElement& E : Elements)
    {
        const FColor C = ColourFor(E);
        if (C == E.Shown) continue;
        E.Shown = C;
        FScSection& S = Sections[E.Section];
        for (int32 v = 0; v < E.Count; ++v) S.Col[E.First + v] = C;
        S.bDirty = true;
    }
    const TArray<FVector2D> NoUV;
    const TArray<FProcMeshTangent> NoTangents;
    int32 Visible = 0;
    for (const FScElement& E : Elements) Visible += E.Shown.A > 0 ? 1 : 0;
    bool bAny = false;
    for (int32 s = 0; s < Sections.Num(); ++s)
    {
        if (!Sections[s].bDirty) continue;
        Mesh->UpdateMeshSection(s, Sections[s].Pos, Sections[s].Nrm, NoUV, Sections[s].Col, NoTangents);
        Sections[s].bDirty = false;
        bAny = true;
    }
    // the in-place section update does not refresh cached draw data in 5.8: rebuild the proxy (a few ms at this size)
    if (bAny) Mesh->MarkRenderStateDirty();
    bRecolour = false;
    LastRecolour = FPlatformTime::Seconds();
}

// ------------------------------------------------------------------ camera and input
void ASitecastScene::Home()
{
    PivotGoal = Bounds.GetCenter() + FVector(1200, -1000, 0) - FVector(0, 0, Bounds.GetCenter().Z) + FVector(0, 0, 1800);
    YawGoal = -124; PitchGoal = -24;
    DistGoal = Bounds.GetExtent().X * 4.2;
}

void ASitecastScene::FrameBox(const FBox& Box, bool)
{
    PivotGoal = Box.GetCenter();
    const double R = FMath::Max(Box.GetExtent().Size(), 1500.0);
    DistGoal = R / FMath::Tan(FMath::DegreesToRadians(20.0)) * 0.95;
    if (PitchGoal > -12) PitchGoal = -22;
}

void ASitecastScene::UpdateCamera(float Dt)
{
    const double K = 1 - FMath::Exp(-Dt * 9.0);
    Pivot = FMath::Lerp(Pivot, PivotGoal, K);
    Yaw = FMath::Lerp(Yaw, YawGoal, K);
    Pitch = FMath::Lerp(Pitch, PitchGoal, K);
    Dist = FMath::Lerp(Dist, DistGoal, K);
    const FRotator R(Pitch, Yaw, 0);
    // the browser's timeline covers the lower part of the frame: lift the subject into the open area
    const FVector Up = FRotationMatrix(R).GetScaledAxis(EAxis::Z);
    Camera->SetActorLocationAndRotation(Pivot - R.Vector() * Dist - Up * Dist * 0.06, R);
}

int32 ASitecastScene::Pick(const FVector2D& Screen) const
{
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    FVector O, D;
    if (!PC || !PC->DeprojectScreenPositionToWorld(Screen.X, Screen.Y, O, D)) return INDEX_NONE;
    const FVector End = O + D * 2000000;
    int32 Best = INDEX_NONE;
    double BestDist = TNumericLimits<double>::Max();
    for (int32 i = 0; i < Elements.Num(); ++i)
    {
        const FScElement& E = Elements[i];
        if (E.Shown.A < 30) continue;  // hidden and ghosted work is not pickable
        if (!FMath::LineBoxIntersection(E.Box.ExpandBy(5), O, End, End - O)) continue;
        for (int32 v = 0; v + 2 < E.Count; v += 3)
        {
            FVector Hit, N;
            const FVector A(SrcPos[E.Src + v]), B(SrcPos[E.Src + v + 1]), C(SrcPos[E.Src + v + 2]);
            if (FMath::SegmentTriangleIntersection(O, End, A, B, C, Hit, N))
            {
                const double Dd = FVector::DistSquared(O, Hit);
                if (Dd < BestDist) { BestDist = Dd; Best = i; }
            }
        }
    }
    return Best;
}

void ASitecastScene::HandleInput(float Dt)
{
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!PC) return;
    float X = 0, Y = 0;
    const bool bHasMouse = PC->GetMousePosition(X, Y);
    const FVector2D M(X, Y);
    if (PC->WasInputKeyJustPressed(EKeys::LeftMouseButton)) { bLeft = true; bMoved = false; PressAt = Last = M; }
    if (PC->WasInputKeyJustPressed(EKeys::RightMouseButton) || PC->WasInputKeyJustPressed(EKeys::MiddleMouseButton)) { bRight = true; bMoved = false; PressAt = Last = M; }
    if (bHasMouse && (bLeft || bRight))
    {
        const FVector2D Delta = M - Last;
        Last = M;
        if (FVector2D::Distance(M, PressAt) > 4) bMoved = true;
        if (bLeft && !PC->IsInputKeyDown(EKeys::LeftShift))
        {
            YawGoal += Delta.X * 0.25;
            PitchGoal = FMath::Clamp(PitchGoal - Delta.Y * 0.2, -89.0, -3.0);
        }
        else
        {
            const FRotator R(Pitch, Yaw, 0);
            const FVector Right = FRotationMatrix(R).GetScaledAxis(EAxis::Y);
            const FVector Up = FVector::CrossProduct(R.Vector(), Right).GetSafeNormal() * -1;
            const double S = Dist * 0.0011;
            PivotGoal += (-Right * Delta.X + Up * Delta.Y) * S;
        }
    }
    if (PC->WasInputKeyJustReleased(EKeys::LeftMouseButton))
    {
        bLeft = false;
        if (!bMoved)
        {
            const double Now = FPlatformTime::Seconds();
            const int32 Hit = Pick(M);
            if (Now - LastClick < 0.35 && Hit != INDEX_NONE)
            {
                FrameBox(Elements[Hit].Box.ExpandBy(600));
            }
            LastClick = Now;
            Selected = Hit;
            FocusAct = INDEX_NONE;
            Highlight.Reset();
            bRecolour = true;
            Send(FString::Printf(TEXT("{\"t\":\"pick\",\"i\":%d}"), Hit));
        }
    }
    if (PC->WasInputKeyJustReleased(EKeys::RightMouseButton) || PC->WasInputKeyJustReleased(EKeys::MiddleMouseButton)) bRight = false;
    if (PC->WasInputKeyJustPressed(EKeys::MouseScrollUp)) DistGoal = FMath::Max(1500.0, DistGoal * 0.86);
    if (PC->WasInputKeyJustPressed(EKeys::MouseScrollDown)) DistGoal = FMath::Min(Bounds.GetSize().Size() * 3, DistGoal / 0.86);
    if (PC->WasInputKeyJustPressed(EKeys::F) && Elements.IsValidIndex(Selected)) FrameBox(Elements[Selected].Box.ExpandBy(600));
    if (PC->WasInputKeyJustPressed(EKeys::H)) Home();
}

void ASitecastScene::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    if (!Camera) return;
    // 5.9 can hand the view back to the controller (e.g. when a stream player joins); keep our camera
    if (APlayerController* PC = GetWorld()->GetFirstPlayerController())
    {
        if (PC->GetViewTarget() != Camera) { PC->bAutoManageActiveCameraTarget = false; PC->SetViewTarget(Camera); }
    }
    HandleInput(DeltaSeconds);
    UpdateCamera(DeltaSeconds);
    if (bRecolour && FPlatformTime::Seconds() - LastRecolour > 0.04) Recolour();
    TickSite(DeltaSeconds);
    FpsAvg = FMath::Lerp(FpsAvg, 1.0 / FMath::Max(DeltaSeconds, 0.001f), 0.05);
    StatTimer += DeltaSeconds;
    if (StatTimer > 1.0)
    {
        StatTimer = 0;
        int32 Visible = 0;
        for (const FScElement& E : Elements) Visible += E.Shown.A > 30 ? 1 : 0;
        Send(FString::Printf(TEXT("{\"t\":\"stats\",\"fps\":%.0f,\"visible\":%d,\"tris\":%d}"), FpsAvg, Visible, SrcPos.Num() / 3));
    }
}
