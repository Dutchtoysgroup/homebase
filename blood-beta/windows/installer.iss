[Setup]
AppId=com.dutchtoysgroup.homebase.blood
AppName=Homebase Blood
AppVersion=0.1.0
DefaultDirName={localappdata}\Programs\Homebase Blood
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableProgramGroupPage=yes
SetupIconFile=..\out\Homebase.ico
UninstallDisplayIcon={app}\Homebase Blood.exe
OutputDir=..\out
OutputBaseFilename=Homebase-Blood-Windows-x64-Setup
Compression=lzma2
SolidCompression=yes

[Languages]
Name: "nl"; MessagesFile: "compiler:Languages\Dutch.isl"

[Files]
Source: "..\out\app\*"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Homebase Blood"; Filename: "{app}\Homebase Blood.exe"

[Run]
Filename: "{app}\Homebase Blood.exe"; Flags: postinstall nowait skipifsilent
