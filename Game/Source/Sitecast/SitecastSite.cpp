// Site environment for presentation: roads, fence, compound, laydown, trees, neighbours, power line (static),
// and tower cranes, workers, trucks and traffic (moving). Cranes and workers follow the work that is active
// on the current date. Everything is built from the engine's basic shapes with a colour per instance, so it
// costs eight draw calls and no downloaded assets. Units are centimetres, like the model.
#include "SitecastScene.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "HAL/PlatformTime.h"
#include "Math/RandomStream.h"

namespace
{
enum EShape { Cube = 0, Cyl = 1, Sph = 2, Cone = 3 };

FLinearColor Hex(uint32 H) { return FLinearColor::FromSRGBColor(FColor((H >> 16) & 255, (H >> 8) & 255, H & 255)); }

struct FBuf
{
    TArray<FTransform> T[4];
    TArray<FLinearColor> C[4];
    // basic shapes are 100 cm and centred on their pivot
    void Add(int32 S, const FVector& At, const FVector& Size, const FRotator& R, const FLinearColor& Col)
    {
        T[S].Add(FTransform(R, At, Size / 100.0));
        C[S].Add(Col);
    }
    // a box from A to B: beams, chords, ropes, rails, road strips
    void Beam(const FVector& A, const FVector& B, double W, double H, const FLinearColor& Col)
    {
        const FVector D = B - A;
        const double L = D.Size();
        if (L > 1) Add(Cube, (A + B) * 0.5, FVector(L, W, H), D.Rotation(), Col);
    }
};

// a local frame: parts are given relative to an origin and a heading
struct FLocalFrame
{
    FVector O;
    FRotator R;
    FVector P(const FVector& L) const { return O + R.RotateVector(L); }
    void Part(FBuf& B, int32 S, const FVector& L, const FVector& Size, const FLinearColor& Col, const FRotator& Local = FRotator::ZeroRotator) const
    {
        B.Add(S, P(L), Size, (R.Quaternion() * Local.Quaternion()).Rotator(), Col);
    }
};

const FRotator WheelRot(0, 0, 90);   // cylinder axis from Z to Y

void Car(FBuf& B, const FLocalFrame& F, const FLinearColor& Paint)
{
    const FLinearColor Glass = Hex(0x1a1d21), Tyre = Hex(0x141414);
    F.Part(B, Cube, FVector(0, 0, 60), FVector(440, 180, 70), Paint);
    F.Part(B, Cube, FVector(-25, 0, 115), FVector(240, 166, 50), Glass);
    F.Part(B, Cube, FVector(-30, 0, 143), FVector(215, 160, 8), Paint);
    for (int32 i = 0; i < 4; ++i)
        F.Part(B, Cyl, FVector(i < 2 ? 140 : -140, i % 2 ? 84 : -84, 33), FVector(66, 66, 22), Tyre, WheelRot);
}

void Truck(FBuf& B, const FLocalFrame& F, int32 Kind)
{
    static const uint32 Cabs[] = { 0xe9e9e6, 0x9b2a22, 0x2b3f5c, 0xe9e9e6, 0x4a4f55 };
    const FLinearColor Cab = Hex(Cabs[Kind % 5]), Dark = Hex(0x1b1c1e), Glass = Hex(0x1a1d21), Tyre = Hex(0x141414);
    F.Part(B, Cube, FVector(0, 0, 95), FVector(850, 236, 40), Dark);
    for (int32 i = 0; i < 6; ++i)
        F.Part(B, Cyl, FVector(i < 2 ? 300 : i < 4 ? -150 : -300, i % 2 ? 112 : -112, 50), FVector(100, 100, 34), Tyre, WheelRot);
    F.Part(B, Cube, FVector(330, 0, 220), FVector(200, 250, 220), Cab);
    F.Part(B, Cube, FVector(431, 0, 262), FVector(6, 230, 90), Glass);
    switch (Kind % 3)
    {
    case 0:  // tipper
        F.Part(B, Cube, FVector(-95, 0, 205), FVector(590, 246, 170), Hex(0x6b6d70));
        break;
    case 1:  // concrete mixer
        F.Part(B, Cyl, FVector(-95, 0, 250), FVector(235, 235, 520), Hex(0xdcdcd8), FRotator(78, 0, 0));
        break;
    default: // flatbed with steel
        F.Part(B, Cube, FVector(-95, 0, 125), FVector(590, 246, 20), Dark);
        for (int32 k = -1; k <= 1; ++k) F.Part(B, Cube, FVector(-95, k * 70, 160), FVector(570, 36, 50), Hex(0x55575a));
        break;
    }
}

void Person(FBuf& B, const FLocalFrame& F, int32 Look)
{
    static const uint32 Vest[] = { 0xff7a1a, 0xd8ef3a, 0xff7a1a, 0xff9a2a };
    static const uint32 Skin[] = { 0xc68e6a, 0x8d5a3b, 0xe0b48c, 0xa86f4c };
    static const uint32 Hat[] = { 0xf2f2f2, 0xf2f2f2, 0xf3d23a, 0xf07a1a };
    F.Part(B, Cyl, FVector(0, 0, 45), FVector(30, 34, 90), Hex(0x232a36));
    F.Part(B, Cyl, FVector(0, 0, 122), FVector(40, 46, 66), Hex(Vest[Look % 4]));
    F.Part(B, Sph, FVector(0, 0, 166), FVector(22, 22, 24), Hex(Skin[(Look / 4) % 4]));
    F.Part(B, Sph, FVector(0, 0, 176), FVector(28, 28, 16), Hex(Hat[(Look / 3) % 4]));
}

void Fill(UInstancedStaticMeshComponent* C, const TArray<FTransform>& T, const TArray<FLinearColor>& Col)
{
    C->ClearInstances();
    if (T.Num() == 0) return;
    C->AddInstances(T, false, true, false);
    for (int32 i = 0; i < Col.Num(); ++i)
    {
        const float D[3] = { Col[i].R, Col[i].G, Col[i].B };
        C->SetCustomData(i, MakeArrayView(D, 3), false);
    }
    C->MarkRenderStateDirty();
}
}  // namespace

void ASitecastScene::MakeSiteComponents()
{
    for (int32 k = 0; k < 8; ++k)
    {
        if (!Shapes.IsValidIndex(k % 4) || !Shapes[k % 4]) return;
        UInstancedStaticMeshComponent* C = NewObject<UInstancedStaticMeshComponent>(this);
        C->SetMobility(EComponentMobility::Movable);
        C->SetStaticMesh(Shapes[k % 4]);
        C->SetNumCustomDataFloats(3);
        if (SiteMat) C->SetMaterial(0, SiteMat);
        C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        C->SetCastShadow(true);
        C->SetupAttachment(GetRootComponent());
        C->RegisterComponent();
        AddInstanceComponent(C);
        (k < 4 ? SiteStatic : SiteDyn).Add(C);
    }
}

void ASitecastScene::ShowSite(bool bOn)
{
    bSite = bOn;
    for (UInstancedStaticMeshComponent* C : SiteStatic) if (C) C->SetVisibility(bOn);
    for (UInstancedStaticMeshComponent* C : SiteDyn) if (C) C->SetVisibility(bOn);
}

// ------------------------------------------------------------------ static layout
void ASitecastScene::BuildSite()
{
    if (SiteStatic.Num() < 4 || !Bounds.IsValid) return;
    const FVector C = Bounds.GetCenter(), E = Bounds.GetExtent();
    const double Grade = (Bounds.Min.Z < 0 && Bounds.Max.Z > 0) ? 0.0 : Bounds.Min.Z;   // same rule as the ground
    SiteGrade = Grade;
    const FBox2D P(FVector2D(C.X - E.X - 1500, C.Y - E.Y * 0.62 - 1500), FVector2D(C.X + E.X + 1500, C.Y + E.Y * 0.62 + 1500));
    SitePad = P;
    const double Zf = Grade - 40;                 // field level
    const double Zr = Zf + 10;                    // road surface
    const FBox2D Rr(P.Min - FVector2D(1600), P.Max + FVector2D(1600));            // ring road centreline
    const FBox2D Fn(Rr.Min - FVector2D(1000), Rr.Max + FVector2D(9000, 1000));   // fence, with a compound on +X
    MainRoadX = Fn.Max.X + 55000;
    FRandomStream R(20261218);
    FBuf B;

    AreaBoxes.Reset();
    for (const FScElement& El : Elements)
    {
        if (AreaBoxes.Num() <= El.Area) AreaBoxes.SetNum(El.Area + 1);
        AreaBoxes[El.Area] += El.Box;
    }

    const FLinearColor Asphalt = Hex(0x3a3b3d), Paint = Hex(0xe8e6df), Gravel = Hex(0x9a958b), Galv = Hex(0x9a9c9c);
    auto Flat = [&](const FBox2D& Q, double Z, double Th, const FLinearColor& Col)
    {
        B.Add(Cube, FVector(Q.GetCenter(), Z - Th * 0.5), FVector(Q.GetSize().X, Q.GetSize().Y, Th), FRotator::ZeroRotator, Col);
    };
    auto Dashes = [&](const FVector& A, const FVector& Bp, double Every)
    {
        const FVector D = Bp - A;
        const int32 N = FMath::FloorToInt(D.Size() / Every);
        for (int32 i = 0; i < N; ++i)
        {
            const FVector S = A + D * ((i + 0.15) / N), T = A + D * ((i + 0.5) / N);
            B.Beam(S + FVector(0, 0, 1), T + FVector(0, 0, 1), 15, 2, Paint);
        }
    };

    // farmland patches beyond the site, then roads on top
    for (int32 i = 0; i < 46; ++i)
    {
        const double Ang = R.FRandRange(0, 2 * PI), Rad = R.FRandRange(45000, 230000);
        const FVector2D At(C.X + Rad * FMath::Cos(Ang), C.Y + Rad * FMath::Sin(Ang));
        if (FMath::Abs(At.X - MainRoadX) < 14000 || (At.X > Fn.Max.X && FMath::Abs(At.Y - C.Y) < 14000)) continue;
        const FVector2D Half(R.FRandRange(6000, 14000), R.FRandRange(5000, 12000));
        static const uint32 Crop[] = { 0x5f7040, 0x7d7a4a, 0x52663a, 0x8a8456, 0x4c5e34 };
        Flat(FBox2D(At - Half, At + Half), Zf + 3, 2, Hex(Crop[i % 5]));
    }
    // ring road around the pad
    const double RW = 800;
    B.Beam(FVector(Rr.Min.X - RW / 2, Rr.Min.Y, Zr - 5), FVector(Rr.Max.X + RW / 2, Rr.Min.Y, Zr - 5), RW, 10, Asphalt);
    B.Beam(FVector(Rr.Min.X - RW / 2, Rr.Max.Y, Zr - 5), FVector(Rr.Max.X + RW / 2, Rr.Max.Y, Zr - 5), RW, 10, Asphalt);
    B.Beam(FVector(Rr.Min.X, Rr.Min.Y, Zr - 5), FVector(Rr.Min.X, Rr.Max.Y, Zr - 5), RW, 10, Asphalt);
    B.Beam(FVector(Rr.Max.X, Rr.Min.Y, Zr - 5), FVector(Rr.Max.X, Rr.Max.Y, Zr - 5), RW, 10, Asphalt);
    // access road to the public road, and the public road itself
    B.Beam(FVector(Rr.Max.X, C.Y, Zr - 5), FVector(MainRoadX, C.Y, Zr - 5), 900, 10, Asphalt);
    B.Beam(FVector(MainRoadX, C.Y - 260000, Zr - 5), FVector(MainRoadX, C.Y + 260000, Zr - 5), 1200, 10, Asphalt);
    Dashes(FVector(Rr.Max.X + 600, C.Y, Zr), FVector(MainRoadX - 700, C.Y, Zr), 900);
    Dashes(FVector(MainRoadX, C.Y - 260000, Zr), FVector(MainRoadX, C.Y - 700, Zr), 1200);
    Dashes(FVector(MainRoadX, C.Y + 700, Zr), FVector(MainRoadX, C.Y + 260000, Zr), 1200);

    // compound strip on +X: cabins and laydown to the north of the gate road, car park to the south
    const double X0 = Rr.Max.X + RW / 2 + 300, X1 = Fn.Max.X - 400;
    const double YN0 = C.Y + 900, YN1 = Fn.Max.Y - 400, YS0 = Fn.Min.Y + 400, YS1 = C.Y - 900;
    Flat(FBox2D(FVector2D(X0, YN0), FVector2D(X1, YN1)), Zf + 6, 4, Gravel);
    Flat(FBox2D(FVector2D(X0, YS0), FVector2D(X1, YS1)), Zf + 6, 4, Gravel);
    // site cabins: two columns, the first double-stacked
    const FLinearColor CabinWhite = Hex(0xe4e4df), Glass = Hex(0x23272c);
    for (int32 j = 0; j < 9; ++j)
    {
        const double Y = YN0 + 700 + j * 420;
        if (Y > YN1 - 400) break;
        for (int32 col = 0; col < 2; ++col)
        {
            const double X = X0 + 800 + col * 1450;
            for (int32 lvl = 0; lvl < (col == 0 && j < 6 ? 2 : 1); ++lvl)
            {
                const double Z = Zf + 10 + 140 + lvl * 285;
                B.Add(Cube, FVector(X, Y, Z), FVector(1200, 300, 280), FRotator::ZeroRotator, CabinWhite);
                B.Add(Cube, FVector(X, Y, Z + 25), FVector(1100, 306, 70), FRotator::ZeroRotator, Glass);
            }
        }
    }
    // laydown: containers, steel on timber, pipe stacks
    static const uint32 Box[] = { 0x8c3a26, 0x2f4a3a, 0x6c7176, 0x34495e, 0x9a6a2a };
    const double LX = X0 + 3500;
    for (int32 j = 0; j < 8; ++j)
    {
        const double Y = YN0 + 500 + j * 330;
        if (Y > YN1 - 300) break;
        for (int32 lvl = 0; lvl < 1 + (j % 3 == 0 ? 1 : 0); ++lvl)
            B.Add(Cube, FVector(LX, Y, Zf + 10 + 130 + lvl * 260), FVector(610, 244, 259), FRotator::ZeroRotator, Hex(Box[(j + lvl) % 5]));
    }
    for (int32 j = 0; j < 6; ++j)
    {
        const double Y = YN0 + 600 + j * 520;
        if (Y > YN1 - 300) break;
        const double X = LX + 1700;
        for (int32 s = -1; s <= 1; s += 2) B.Add(Cube, FVector(X + s * 450, Y, Zf + 20), FVector(30, 300, 20), FRotator::ZeroRotator, Hex(0x5a4632));
        for (int32 k = 0; k < 5; ++k)
            B.Add(Cube, FVector(X, Y - 120 + k * 60, Zf + 55 + (k % 2) * 50), FVector(1200, 40, 50), FRotator::ZeroRotator, Hex(0x4f5154));
    }
    for (int32 j = 0; j < 3; ++j)
    {
        const double Y = YN0 + 900 + j * 900, X = LX + 3300;
        if (Y > YN1 - 300 || X > X1 - 700) break;
        for (int32 row = 0; row < 3; ++row)
            for (int32 k = 0; k < 3 - row; ++k)
                B.Add(Cyl, FVector(X, Y - (2 - row) * 32 + k * 64, Zf + 40 + row * 55), FVector(60, 60, 1200), FRotator(90, 0, 0), Hex(0xa58a4a));
    }
    // car park with bays
    static const uint32 Paints[] = { 0xf2f2f2, 0xb8bbbe, 0x1c1c1e, 0x6b6e72, 0x1f2f4f, 0x8e1b1b, 0xc9bfa6, 0xf2f2f2, 0x9aa0a6 };
    for (int32 row = 0; row < 4; ++row)
    {
        const double Y = YS1 - 700 - row * 1100;
        if (Y < YS0 + 400) break;
        for (double X = X0 + 500; X < X1 - 300; X += 290)
        {
            B.Beam(FVector(X - 145, Y - 260, Zf + 9), FVector(X - 145, Y + 260, Zf + 9), 12, 2, Paint);
            if (R.FRand() < 0.72f) Car(B, FLocalFrame{ FVector(X, Y, Zf + 8), FRotator(0, row % 2 ? 90 : -90, 0) }, Hex(Paints[R.RandRange(0, 8)]));
        }
    }

    // perimeter fence with a gate on the access road
    const double FZ = Zf + 10;
    auto FenceRun = [&](const FVector2D& A, const FVector2D& Bp)
    {
        const FVector Pa(A, FZ), Pb(Bp, FZ);
        const int32 N = FMath::Max(1, FMath::CeilToInt((Pb - Pa).Size() / 450));
        for (int32 i = 0; i <= N; ++i) B.Add(Cyl, FMath::Lerp(Pa, Pb, double(i) / N) + FVector(0, 0, 100), FVector(8, 8, 200), FRotator::ZeroRotator, Galv);
        for (double H : { 40.0, 120.0, 195.0 }) B.Beam(Pa + FVector(0, 0, H), Pb + FVector(0, 0, H), 4, 4, Galv);
    };
    FenceRun(FVector2D(Fn.Min.X, Fn.Min.Y), FVector2D(Fn.Max.X, Fn.Min.Y));
    FenceRun(FVector2D(Fn.Min.X, Fn.Max.Y), FVector2D(Fn.Max.X, Fn.Max.Y));
    FenceRun(FVector2D(Fn.Min.X, Fn.Min.Y), FVector2D(Fn.Min.X, Fn.Max.Y));
    FenceRun(FVector2D(Fn.Max.X, Fn.Min.Y), FVector2D(Fn.Max.X, C.Y - 700));
    FenceRun(FVector2D(Fn.Max.X, C.Y + 700), FVector2D(Fn.Max.X, Fn.Max.Y));
    B.Add(Cube, FVector(Fn.Max.X - 500, C.Y + 1100, Zf + 140), FVector(300, 250, 260), FRotator::ZeroRotator, CabinWhite);  // gatehouse
    B.Beam(FVector(Fn.Max.X, C.Y - 650, Zf + 110), FVector(Fn.Max.X, C.Y + 100, Zf + 110), 10, 10, Hex(0xd23c2c));       // barrier

    // trees: two belts outside the fence, woodland clusters, roadside rows
    auto Tree = [&](const FVector2D& At, double S)
    {
        static const uint32 Leaf[] = { 0x2c4a22, 0x3a5a2a, 0x24401c, 0x46643a, 0x335226 };
        const FLinearColor L = Hex(Leaf[R.RandRange(0, 4)]);
        B.Add(Cyl, FVector(At, Zf + 150 * S), FVector(35 * S, 35 * S, 300 * S), FRotator::ZeroRotator, Hex(0x4a3a2a));
        if (R.FRand() < 0.35f) B.Add(Cone, FVector(At, Zf + 650 * S), FVector(420 * S, 420 * S, 900 * S), FRotator::ZeroRotator, L);
        else B.Add(Sph, FVector(At, Zf + 520 * S), FVector(560 * S, 560 * S, 480 * S), FRotator::ZeroRotator, L);
    };
    auto Clear = [&](const FVector2D& At)
    {
        if (FMath::Abs(At.X - MainRoadX) < 1600) return false;
        if (At.X > Fn.Min.X - 400 && At.X < MainRoadX && FMath::Abs(At.Y - C.Y) < 1300) return false;
        return !(At.X > Fn.Min.X - 300 && At.X < Fn.Max.X + 300 && At.Y > Fn.Min.Y - 300 && At.Y < Fn.Max.Y + 300);
    };
    for (double Off : { 1300.0, 2600.0 })
    {
        const FBox2D T(Fn.Min - FVector2D(Off), Fn.Max + FVector2D(Off));
        const FVector2D Cs[5] = { T.Min, FVector2D(T.Max.X, T.Min.Y), T.Max, FVector2D(T.Min.X, T.Max.Y), T.Min };
        for (int32 s = 0; s < 4; ++s)
        {
            const int32 N = FMath::CeilToInt((Cs[s + 1] - Cs[s]).Size() / 950);
            for (int32 i = 0; i < N; ++i)
            {
                const FVector2D At = FMath::Lerp(Cs[s], Cs[s + 1], (i + R.FRandRange(0.f, 0.6f)) / N) + FVector2D(R.FRandRange(-250, 250), R.FRandRange(-250, 250));
                if (Clear(At)) Tree(At, R.FRandRange(0.8f, 1.25f));
            }
        }
    }
    for (int32 k = 0; k < 70; ++k)
    {
        const double Ang = R.FRandRange(0, 2 * PI), Rad = R.FRandRange(30000, 200000);
        const FVector2D Ctr(C.X + Rad * FMath::Cos(Ang), C.Y + Rad * FMath::Sin(Ang));
        const int32 N = R.RandRange(8, 26);
        for (int32 i = 0; i < N; ++i)
        {
            const FVector2D At = Ctr + FVector2D(R.FRandRange(-3500, 3500), R.FRandRange(-3500, 3500));
            if (Clear(At)) Tree(At, R.FRandRange(0.8f, 1.4f));
        }
    }
    for (double Y = C.Y - 250000; Y < C.Y + 250000; Y += 1800)
        for (int32 s = -1; s <= 1; s += 2)
        {
            const FVector2D At(MainRoadX + s * R.FRandRange(1300, 1700), Y + R.FRandRange(-300, 300));
            if (FMath::Abs(At.Y - C.Y) > 1500 && R.FRand() < 0.7f) Tree(At, R.FRandRange(0.9f, 1.2f));
        }

    // neighbours: an industrial estate along the access road, a town across the public road
    static const uint32 Shed[] = { 0xc9c8c2, 0xb4b6b5, 0xd6cfbf, 0x9ea4a8 };
    for (int32 i = 0; i < 12; ++i)
    {
        const double X = Fn.Max.X + 9000 + (i / 2) * 7000 + R.FRandRange(-800, 800);
        if (X > MainRoadX - 6000) break;
        const double S = i % 2 ? 1 : -1;
        const FVector Size(R.FRandRange(3500, 5500), R.FRandRange(3000, 5500), R.FRandRange(800, 1300));
        const FVector At(X, C.Y + S * (2500 + Size.Y / 2), Zf + Size.Z / 2);
        B.Add(Cube, At, Size, FRotator::ZeroRotator, Hex(Shed[i % 4]));
        B.Add(Cube, At + FVector(0, 0, Size.Z / 2), FVector(Size.X - 120, Size.Y - 120, 30), FRotator::ZeroRotator, Hex(0x5b5e61));
        Flat(FBox2D(FVector2D(X - Size.X / 2, C.Y + S * 700), FVector2D(X + Size.X / 2, C.Y + S * 2400)), Zf + 6, 4, Asphalt);
    }
    static const uint32 Wall[] = { 0xe6dfd2, 0xd9d2c3, 0xc7bfae, 0xefe9de, 0xbfb7a7 };
    static const uint32 Roof[] = { 0x7a3b2a, 0x4a4c50, 0x8a4a32, 0x5a5048 };
    for (double X = MainRoadX + 3200; X < MainRoadX + 40000; X += 2600)
        for (double Y = C.Y - 90000; Y < C.Y + 90000; Y += 2200)
        {
            if (R.FRand() < 0.3f) { if (R.FRand() < 0.5f) Tree(FVector2D(X, Y), 1.0); continue; }
            const FVector Size(R.FRandRange(900, 1300), R.FRandRange(800, 1100), R.FRandRange(550, 750));
            const FVector At(X + R.FRandRange(-300, 300), Y + R.FRandRange(-250, 250), Zf + Size.Z / 2);
            B.Add(Cube, At, Size, FRotator::ZeroRotator, Hex(Wall[R.RandRange(0, 4)]));
            // pitched roof: a cube turned 45 degrees about the ridge, half of it inside the walls
            const double Rs = Size.Y / FMath::Sqrt(2.0);
            B.Add(Cube, At + FVector(0, 0, Size.Z / 2), FVector(Size.X + 60, Rs, Rs), FRotator(0, 0, 45), Hex(Roof[R.RandRange(0, 3)]));
        }

    // grid connection: a line of pylons leaving the -Y side
    const FLinearColor Steel = Hex(0x8e9294);
    TArray<FVector> Tips;
    for (int32 i = 0; i < 7; ++i)
    {
        const FVector Base(C.X - E.X * 0.4, Fn.Min.Y - 6000 - i * 32000, Zf);
        const double H = 4600;
        for (int32 c = 0; c < 4; ++c)
        {
            const FVector Foot = Base + FVector(c < 2 ? 420 : -420, c % 2 ? 420 : -420, 0);
            const FVector Top = Base + FVector(c < 2 ? 70 : -70, c % 2 ? 70 : -70, H);
            B.Beam(Foot, Top, 18, 18, Steel);
        }
        for (int32 lvl = 0; lvl < 6; ++lvl)
        {
            const double Z = 500 + lvl * 650, Wd = FMath::Lerp(420.0, 70.0, Z / H);
            B.Beam(Base + FVector(-Wd, -Wd, Z), Base + FVector(Wd, Wd, Z + 650), 8, 8, Steel);
            B.Beam(Base + FVector(Wd, -Wd, Z), Base + FVector(-Wd, Wd, Z + 650), 8, 8, Steel);
        }
        for (double Z : { 3300.0, 3950.0 })
            B.Beam(Base + FVector(-1300, 0, Z), Base + FVector(1300, 0, Z), 20, 30, Steel);
        for (double Z : { 3300.0, 3950.0 })
            for (int32 s = -1; s <= 1; s += 2) Tips.Add(Base + FVector(s * 1250, 0, Z - 120));
    }
    for (int32 i = 0; i + 4 < Tips.Num(); ++i) B.Beam(Tips[i], Tips[i + 4], 4, 4, Hex(0x2a2a2a));

    for (int32 s = 0; s < 4; ++s) Fill(SiteStatic[s], B.T[s], B.C[s]);

    // truck loop: in along the access road, round the ring road, out again
    TruckPath = {
        FVector(MainRoadX - 700, C.Y - 230, Zr), FVector(Rr.Max.X, C.Y - 230, Zr), FVector(Rr.Max.X - 200, Rr.Min.Y + 200, Zr),
        FVector(Rr.Min.X + 200, Rr.Min.Y + 200, Zr), FVector(Rr.Min.X + 200, Rr.Max.Y - 200, Zr), FVector(Rr.Max.X - 200, Rr.Max.Y - 200, Zr),
        FVector(Rr.Max.X, C.Y + 230, Zr), FVector(MainRoadX - 700, C.Y + 230, Zr) };
    TruckCum.Reset();
    double L = 0;
    for (int32 i = 0; i < TruckPath.Num(); ++i)
    {
        TruckCum.Add(L);
        L += (TruckPath[(i + 1) % TruckPath.Num()] - TruckPath[i]).Size();
    }
    TruckCum.Add(L);
    for (int32& N : DynCount) N = -1;
    ShowSite(bSite);
}

// ------------------------------------------------------------------ cranes and crews follow the active work
void ASitecastScene::PlanSite()
{
    // active activities on this date; before work starts or between phases, the next ones to start
    TArray<int32> Active;
    for (int32 a = 0; a < Acts.Num(); ++a) if (Day >= Acts[a].CS && Day <= Acts[a].CF) Active.Add(a);
    if (Active.Num() == 0)
    {
        int32 Next = MAX_int32;
        for (const FScActivity& A : Acts) if (A.CS > Day) Next = FMath::Min(Next, A.CS);
        for (int32 a = 0; a < Acts.Num(); ++a) if (Acts[a].CS == Next) Active.Add(a);
    }
    uint32 Key = 0x9e3779b9;
    for (int32 a : Active) Key = HashCombine(Key, GetTypeHash(a));
    if (Key == PlanKey) return;
    PlanKey = Key;
    for (int32& Nc : DynCount) Nc = -1;   // new layout: refill colours too

    TSet<int32> ActSet(Active);
    TArray<int32> Work;
    TMap<int32, FBox> AreaWork;
    TMap<int32, int32> AreaCount;
    for (int32 i = 0; i < Elements.Num(); ++i)
    {
        const FScElement& El = Elements[i];
        if (!ActSet.Contains(El.Act)) continue;
        Work.Add(i);
        AreaWork.FindOrAdd(El.Area, FBox(ForceInit)) += El.Box;
        AreaCount.FindOrAdd(El.Area) += 1;
    }
    FRandomStream R(int32(Key & 0x7fffffff));

    // up to three tower cranes, at the busiest areas, standing just outside the area's footprint
    AreaCount.ValueSort([](int32 A, int32 B) { return A > B; });
    TArray<FScCrane> Next;
    for (const TPair<int32, int32>& It : AreaCount)
    {
        if (Next.Num() >= 3 || It.Value < 3) break;
        const FBox Ab = AreaBoxes.IsValidIndex(It.Key) ? AreaBoxes[It.Key] : AreaWork[It.Key];
        const FBox Wb = AreaWork[It.Key];
        const FVector2D Corners[4] = { FVector2D(Ab.Max.X + 800, Ab.Max.Y + 800), FVector2D(Ab.Min.X - 800, Ab.Max.Y + 800),
                                       FVector2D(Ab.Max.X + 800, Ab.Min.Y - 800), FVector2D(Ab.Min.X - 800, Ab.Min.Y - 800) };
        // a corner on the pad that is clear of every other building's footprint
        auto Free = [&](const FVector2D& Q)
        {
            if (!SitePad.IsInside(Q)) return false;
            for (const FBox& Other : AreaBoxes)
                if (Other.IsValid && Q.X > Other.Min.X - 300 && Q.X < Other.Max.X + 300 && Q.Y > Other.Min.Y - 300 && Q.Y < Other.Max.Y + 300) return false;
            return true;
        };
        FVector2D Spot = Corners[0];
        bool bFound = false;
        for (double Push : { 0.0, 1200.0, 2400.0 })
        {
            for (const FVector2D& Cn : Corners)
            {
                const FVector2D Q = Cn + (Cn - FVector2D(Ab.GetCenter())).GetSafeNormal() * Push;
                if (Free(Q)) { Spot = Q; bFound = true; break; }
            }
            if (bFound) break;
        }
        if (!bFound) continue;
        bool bTooClose = false;
        for (const FScCrane& Cr : Next) bTooClose |= FVector2D::Distance(FVector2D(Cr.Base), Spot) < 3000;
        if (bTooClose) continue;
        FScCrane Cr;
        Cr.Base = FVector(Spot, SiteGrade - 25);
        Cr.H = FMath::Clamp(Ab.Max.Z - SiteGrade + 1800, 3500.0, 12000.0);
        const FVector2D ToWork = FVector2D(Wb.GetCenter()) - Spot;
        Cr.Yaw0 = FMath::RadiansToDegrees(FMath::Atan2(ToWork.Y, ToWork.X));
        Cr.Jib = FMath::Clamp(ToWork.Size() + Wb.GetExtent().Size2D() * 0.6, 3000.0, 6500.0);
        Cr.HookZ = FMath::Min(Wb.Max.Z + 700, Cr.Base.Z + Cr.H - 400);
        Cr.Phase = R.FRandRange(0, 6.28f);
        Next.Add(Cr);
    }
    if (Next.Num() > 0 || Work.Num() == 0) Cranes = Next;

    // crews: people at ground level around the active elements, some walking short beats
    Workers.Reset();
    const int32 N = Work.Num() ? FMath::Min(70, 12 + Work.Num() / 3) : 0;
    for (int32 i = 0; i < N; ++i)
    {
        const FBox Bx = Elements[Work[R.RandRange(0, Work.Num() - 1)]].Box;
        const double Ang = R.FRandRange(0, 2 * PI);
        const FVector2D Dir(FMath::Cos(Ang), FMath::Sin(Ang));
        FVector2D At = FVector2D(Bx.GetCenter()) + Dir * (Bx.GetExtent().Size2D() + R.FRandRange(150, 600));
        At.X = FMath::Clamp(At.X, SitePad.Min.X + 200, SitePad.Max.X - 200);
        At.Y = FMath::Clamp(At.Y, SitePad.Min.Y + 200, SitePad.Max.Y - 200);
        FScWorker W;
        W.A = FVector(At, SiteGrade - 25);
        const double Walk = R.FRandRange(0, 2 * PI);
        W.B = W.A + FVector(FMath::Cos(Walk), FMath::Sin(Walk), 0) * R.FRandRange(250, 900);
        W.Speed = R.FRand() < 0.45f ? 0 : R.FRandRange(0.08f, 0.16f);
        W.Phase = R.FRandRange(0, 6.28f);
        W.Look = R.RandRange(0, 63);
        Workers.Add(W);
    }
}

// ------------------------------------------------------------------ moving parts, every frame
void ASitecastScene::TickSite(float Dt)
{
    if (!bSite || SiteDyn.Num() < 4 || TruckCum.Num() < 2 || Elements.Num() == 0) return;
    SiteTime += Dt;
    if (FPlatformTime::Seconds() - LastPlan > 0.4) { LastPlan = FPlatformTime::Seconds(); PlanSite(); }
    const double T = SiteTime;
    FBuf B;

    // tower cranes: fixed lattice mast, slewing jib, travelling trolley, hook and a steel load
    const FLinearColor White = Hex(0xecebe6), Concrete = Hex(0x8f8d88), Dark = Hex(0x2a2c2f), Rope = Hex(0x222222);
    for (const FScCrane& Cr : Cranes)
    {
        const double H = Cr.H;
        const FLocalFrame Mast{ Cr.Base, FRotator(0, Cr.Yaw0, 0) };
        Mast.Part(B, Cube, FVector(0, 0, 75), FVector(700, 700, 150), Concrete);
        for (int32 c = 0; c < 4; ++c)
            Mast.Part(B, Cube, FVector(c < 2 ? 90 : -90, c % 2 ? 90 : -90, H / 2), FVector(24, 24, H), White);
        const int32 Bays = FMath::FloorToInt(H / 300);
        for (int32 k = 0; k < Bays; ++k)
            for (int32 f = 0; f < 4; ++f)
            {
                const double Z = k * 300, Sg = (k % 2) ? 1 : -1;
                const FVector A = f < 2 ? FVector(f ? 90 : -90, -90 * Sg, Z) : FVector(-90 * Sg, f == 2 ? 90 : -90, Z);
                const FVector Bp = f < 2 ? FVector(f ? 90 : -90, 90 * Sg, Z + 300) : FVector(90 * Sg, f == 2 ? 90 : -90, Z + 300);
                B.Beam(Mast.P(A), Mast.P(Bp), 10, 10, White);
            }
        const double Slew = Cr.Yaw0 + 38 * FMath::Sin(T * 0.11 + Cr.Phase);
        const FLocalFrame Top{ Cr.Base, FRotator(0, Slew, 0) };
        Top.Part(B, Cube, FVector(0, 0, H + 60), FVector(320, 320, 120), White);
        Top.Part(B, Cube, FVector(170, 210, H + 190), FVector(230, 170, 200), White);
        Top.Part(B, Cube, FVector(287, 210, H + 205), FVector(6, 150, 100), Hex(0x1d2126));
        const FVector Apex(0, 0, H + 1050);
        for (int32 c = 0; c < 4; ++c) B.Beam(Top.P(FVector(c < 2 ? 90 : -90, c % 2 ? 90 : -90, H + 120)), Top.P(Apex), 16, 16, White);
        // jib: two bottom chords, one top chord, zig-zag lacing
        const double J = Cr.Jib;
        for (int32 s = -1; s <= 1; s += 2) B.Beam(Top.P(FVector(0, s * 75, H + 150)), Top.P(FVector(J, s * 75, H + 150)), 18, 18, White);
        B.Beam(Top.P(FVector(0, 0, H + 330)), Top.P(FVector(J - 150, 0, H + 330)), 18, 18, White);
        for (double X = 0; X + 300 <= J; X += 300)
            for (int32 s = -1; s <= 1; s += 2) B.Beam(Top.P(FVector(X, s * 75, H + 150)), Top.P(FVector(X + 150, 0, H + 330)), 8, 8, White),
                                                B.Beam(Top.P(FVector(X + 150, 0, H + 330)), Top.P(FVector(X + 300, s * 75, H + 150)), 8, 8, White);
        Top.Part(B, Cube, FVector(-850, 0, H + 170), FVector(1700, 190, 40), White);
        Top.Part(B, Cube, FVector(-1500, 0, H + 40), FVector(360, 260, 280), Concrete);
        B.Beam(Top.P(Apex), Top.P(FVector(J * 0.62, 0, H + 330)), 6, 6, Rope);
        B.Beam(Top.P(Apex), Top.P(FVector(-1650, 0, H + 190)), 6, 6, Rope);
        // trolley, hoist rope, hook block and a beam on slings
        const double D = J * (0.55 + 0.3 * FMath::Sin(T * 0.07 + Cr.Phase * 2));
        const double Hz = Cr.HookZ + 260 * FMath::Sin(T * 0.17 + Cr.Phase);
        Top.Part(B, Cube, FVector(D, 0, H + 120), FVector(130, 170, 40), Dark);
        B.Beam(Top.P(FVector(D, 0, H + 100)), Top.P(FVector(D, 0, Hz + 70)), 4, 4, Rope);
        Top.Part(B, Cube, FVector(D, 0, Hz + 35), FVector(50, 40, 70), Hex(0xe8b21c));
        const FLocalFrame Hung{ Top.P(FVector(D, 0, Hz - 140)), FRotator(0, Slew + 25, 0) };
        Hung.Part(B, Cube, FVector::ZeroVector, FVector(620, 32, 52), Hex(0x4f5154));
        for (int32 s = -1; s <= 1; s += 2) B.Beam(Top.P(FVector(D, 0, Hz)), Hung.P(FVector(s * 220, 0, 26)), 3, 3, Rope);
    }

    // crews
    for (const FScWorker& W : Workers)
    {
        const double U = W.Speed > 0 ? 0.5 - 0.5 * FMath::Cos(T * W.Speed * 2 + W.Phase) : 0.3;
        const FVector At = FMath::Lerp(W.A, W.B, U);
        const bool bOut = FMath::Sin(T * W.Speed * 2 + W.Phase) >= 0;
        const FVector Dir = (W.B - W.A) * (bOut ? 1 : -1);
        const double Face = W.Speed > 0 ? Dir.Rotation().Yaw : FMath::Fmod(W.Phase * 57.3, 360.0);
        Person(B, FLocalFrame{ At, FRotator(0, Face, 0) }, W.Look);
    }

    // trucks on the site loop
    const double Loop = TruckCum.Last();
    auto PathAt = [&](double S)
    {
        S = FMath::Fmod(S, Loop); if (S < 0) S += Loop;
        int32 i = 0;
        while (i + 1 < TruckCum.Num() - 1 && TruckCum[i + 1] <= S) ++i;
        const FVector& A = TruckPath[i];
        const FVector& Bp = TruckPath[(i + 1) % TruckPath.Num()];
        const double Seg = TruckCum[i + 1] - TruckCum[i];
        return FMath::Lerp(A, Bp, Seg > 0 ? (S - TruckCum[i]) / Seg : 0.0);
    };
    for (int32 k = 0; k < 7; ++k)
    {
        const double S = T * 850 + Loop * k / 7.0;
        const FVector At = PathAt(S), Dir = PathAt(S + 500) - PathAt(S - 500);
        Truck(B, FLocalFrame{ At, FRotator(0, Dir.Rotation().Yaw, 0) }, k);
    }
    // traffic on the public road
    static const uint32 Paints[] = { 0xf2f2f2, 0xb8bbbe, 0x1c1c1e, 0x6b6e72, 0x1f2f4f, 0x8e1b1b, 0xc9bfa6 };
    const FVector C = Bounds.GetCenter();
    for (int32 k = 0; k < 16; ++k)
    {
        const double Sg = k % 2 ? 1 : -1, Span = 500000;
        double Y = FMath::Fmod(T * 1700 * Sg + k * Span / 16.0, Span);
        if (Y < 0) Y += Span;
        const FVector At(MainRoadX - Sg * 300, C.Y - Span / 2 + Y, SiteGrade - 30);
        if (k % 5 == 4) Truck(B, FLocalFrame{ At, FRotator(0, Sg > 0 ? 90 : -90, 0) }, k);
        else Car(B, FLocalFrame{ At, FRotator(0, Sg > 0 ? 90 : -90, 0) }, Hex(Paints[k % 7]));
    }

    for (int32 s = 0; s < 4; ++s)
    {
        if (B.T[s].Num() != DynCount[s])
        {
            Fill(SiteDyn[s], B.T[s], B.C[s]);
            DynCount[s] = B.T[s].Num();
        }
        else if (DynCount[s] > 0)
        {
            SiteDyn[s]->BatchUpdateInstancesTransforms(0, B.T[s], true, true, true);
        }
    }
}
