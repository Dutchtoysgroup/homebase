// Homebase op Azure, in EXITNotion-RG: App Service (Linux, Node 22) en een Storage-account voor uploads.
// De database staat op het DTG-dataplatform (dtg-data-platform-pg, database dtg_data, schema app_homebase).
// De app logt daar in met zijn managed identity; het schema en de login komen uit de dataplatform-migraties
// (repo dtg-data-platform). Uitrollen: zie docs/azure-setup.md.

@description('Regio. West Europe ligt het dichtst bij en houdt data in de EU.')
param location string = 'westeurope'

@description('Naam van de web-app; ook de naam van de database-login op het dataplatform.')
param appName string = 'dtg-homebase-weu'

@description('Publieke URL van de app, zonder slash aan het eind.')
param appUrl string = 'https://${appName}.azurewebsites.net'

@description('PostgreSQL-server van het dataplatform.')
param databaseHost string = 'dtg-data-platform-pg.postgres.database.azure.com'

@description('Database op het dataplatform.')
param databaseName string = 'dtg_data'

@secure()
@description('Willekeurige geheime sleutel voor sessies (openssl rand -base64 32).')
param authSecret string

@description('Directory (tenant) ID van Dutch Toys Group in Entra ID.')
param entraTenantId string = tenant().tenantId

@description('Application (client) ID van de app-registratie "Homebase".')
param entraClientId string

@secure()
@description('Client secret van de app-registratie.')
param entraClientSecret string

@description('Optioneel: object-ID van een Entra-groep met beheerders. Leeg = ADMIN_EMAILS.')
param adminGroupId string = ''

@description('Beheerders als komma-gescheiden e-mailadressen (alleen als er geen groep is).')
param adminEmails string = ''

@description('App Service-plan. B1 is genoeg voor een handvol tot enkele tientallen gebruikers.')
param appServiceSku string = 'B1'

@description('Storage-account voor uploads (3-24 tekens, kleine letters en cijfers).')
param storageName string = 'dtghomebaseweu'

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: 'asp-homebase-weu'
  location: location
  sku: { name: appServiceSku }
  kind: 'linux'
  properties: { reserved: true }
}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName
  location: location
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false // alleen de managed identity van de app, geen sleutels
    supportsHttpsTrafficOnly: true
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    deleteRetentionPolicy: { enabled: true, days: 30 }
    containerDeleteRetentionPolicy: { enabled: true, days: 30 }
  }
}

resource uploads 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'uploads'
  properties: { publicAccess: 'None' }
}

resource app 'Microsoft.Web/sites@2023-12-01' = {
  name: appName
  location: location
  kind: 'app,linux'
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'NODE|22-lts'
      appCommandLine: 'bash startup.sh'
      alwaysOn: true
      webSocketsEnabled: true
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      healthCheckPath: '/login'
      appSettings: [
        { name: 'NODE_ENV', value: 'production' }
        { name: 'TZ', value: 'Europe/Amsterdam' } // 'vandaag' bij taken en kalender in Nederlandse tijd
        { name: 'SCM_DO_BUILD_DURING_DEPLOYMENT', value: 'false' }
        // Login op het dataplatform met de managed identity; de gebruikersnaam is de naam van de web-app.
        { name: 'DATABASE_URL', value: 'postgres://${appName}@${databaseHost}:5432/${databaseName}?sslmode=require' }
        { name: 'DATABASE_AUTH', value: 'entra' }
        { name: 'AUTH_SECRET', value: authSecret }
        { name: 'AUTH_URL', value: appUrl }
        { name: 'AUTH_TRUST_HOST', value: 'true' }
        { name: 'AUTH_MICROSOFT_ENTRA_ID_ID', value: entraClientId }
        { name: 'AUTH_MICROSOFT_ENTRA_ID_SECRET', value: entraClientSecret }
        { name: 'AUTH_MICROSOFT_ENTRA_ID_ISSUER', value: '${environment().authentication.loginEndpoint}${entraTenantId}/v2.0' }
        { name: 'ADMIN_GROUP_ID', value: adminGroupId }
        { name: 'ADMIN_EMAILS', value: adminEmails }
        { name: 'AZURE_STORAGE_ACCOUNT', value: storage.name }
        { name: 'AZURE_STORAGE_CONTAINER', value: uploads.name }
        // AUTH_DEV_LOGIN staat hier bewust NIET: de testlogin werkt nooit op Azure.
      ]
    }
  }
}

// De app mag in de uploads-container lezen en schrijven met zijn eigen identiteit (geen sleutels in de configuratie).
resource blobContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storage.id, app.id, 'blob-contributor')
  scope: storage
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
    principalId: app.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

output appName string = app.name
output appUrl string = appUrl
output principalId string = app.identity.principalId
output storageAccount string = storage.name
