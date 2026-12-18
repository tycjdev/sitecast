#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GameFramework/GameModeBase.h"
#include "SitecastScene.generated.h"

class UProceduralMeshComponent;
class UMaterialInterface;
class ACameraActor;

UCLASS()
class ASitecastMode : public AGameModeBase
{
    GENERATED_BODY()
public:
    ASitecastMode();
    virtual void StartPlay() override;
};

struct FScElement
{
    int32 Act = -1;
    FLinearColor Base = FLinearColor::Gray;
    uint8 Rev = 0, Disc = 0, Area = 0;
    bool bMetal = false;
    FBox Box = FBox(ForceInit);
    int32 Section = -1, First = 0, Count = 0;   // vertex range inside its mesh section
    int32 Src = 0;                              // first vertex in the source buffer (picking)
    FColor Shown = FColor(0, 0, 0, 0);
};

struct FScActivity
{
    FString Code;
    int32 BS = 0, BF = 0, CS = 0, CF = 0;       // days since 2000-01-01
    bool bCrit = false;
};

struct FScSection
{
    TArray<FVector> Pos, Nrm;
    TArray<int32> Idx;
    TArray<FColor> Col;
    TArray<int32> Elements;
    bool bDirty = false;
};

UCLASS()
class ASitecastScene : public AActor
{
    GENERATED_BODY()
public:
    ASitecastScene();
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;

    UFUNCTION()
    void OnUI(const FString& Descriptor);

private:
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> Mesh;
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> Ground;
    UPROPERTY() TObjectPtr<UActorComponent> Bridge;
    UPROPERTY() TObjectPtr<UMaterialInterface> Matte;
    UPROPERTY() TObjectPtr<UMaterialInterface> Metal;
    UPROPERTY() TObjectPtr<ACameraActor> Camera;

    TArray<FScElement> Elements;
    TArray<FScActivity> Acts;
    TArray<FScSection> Sections;
    TArray<FVector3f> SrcPos;
    TArray<FLinearColor> DiscColours;
    FBox Bounds = FBox(ForceInit);

    // view state
    int32 Day = 0, DataDay = 0;
    FString Mode = TEXT("status");
    bool bGhost = true;
    TSet<int32> HiddenAreas, HiddenDiscs;
    int32 Selected = INDEX_NONE;
    int32 FocusAct = INDEX_NONE;
    TSet<int32> Highlight;
    bool bRecolour = true;
    double LastRecolour = 0;

    // camera: smoothed orbit around a pivot
    FVector Pivot = FVector::ZeroVector, PivotGoal = FVector::ZeroVector;
    double Yaw = -122, Pitch = -27, Dist = 30000, YawGoal = -122, PitchGoal = -27, DistGoal = 30000;
    bool bLeft = false, bRight = false, bMoved = false;
    FVector2D PressAt, Last;
    double LastClick = -10;
    double StatTimer = 0, FpsAvg = 60;

    bool Load(const FString& Dir);
    void LoadProject(const FString& Id);
    FString ProjectsRoot, Loaded;
    void BuildMesh();
    void BuildEnvironment();
    void BuildBridge();
    void Send(const FString& Json);
    void Recolour();
    FColor ColourFor(const FScElement& E) const;
    void HandleInput(float Dt);
    void UpdateCamera(float Dt);
    int32 Pick(const FVector2D& Screen) const;
    void FrameBox(const FBox& Box, bool bKeepAngles = true);
    void Home();
    static int32 DayOf(const FString& Iso);
};
