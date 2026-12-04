// Homebase op Azure, in EXITNotion-RG: App Service (Linux, Node 22) en een Storage-account voor uploads.
// De database staat op het DTG-dataplatform (dtg-data-platform-pg, database dtg_data, schema app_homebase).
// De app logt daar in met zijn managed identity; het schema en de login komen uit de dataplatform-migraties
// (repo dtg-data-platform, V363/V364). De database is alleen via het private endpoint bereikbaar, dus de app
// zit met VNet-integratie in het netwerk van het dataplatform. Aanmelden gaat via admin.dashboard-exit.com
// (het Marketing-account, SSO-ticket). Uitrollen: zie docs/azure-setup.md.

@description('Regio. West Europe ligt het dichtst bij en houdt data in de EU.')
param location string = 'westeurope'

@description('Naam van de web-app; ook de naam van de database-login op het dataplatform.')
param appName string = 'dtg-homebase-weu'

@description('Publieke URL van de app, zonder slash aan het eind.')
param appUrl string = 'https://homebase.dashboard-exit.com'

@description('PostgreSQL-server van het dataplatform.')
param databaseHost string = 'dtg-data-platform-pg.postgres.database.azure.com'

@description('Database op het dataplatform.')
param databaseName string = 'dtg_data'

@secure()
@description('Willekeurige geheime sleutel voor sessies (openssl rand -base64 32).')
param authSecret string

@description('Platformdashboard dat de aanmelding doorgeeft (app "homebase" in sso-uitgifte.ts).')
param adminSsoUrl string = 'https://admin.dashboard-exit.com'

@secure()
@description('Gedeeld geheim met admin (daar SSO_HOMEBASE_SECRET), minstens 32 tekens.')
param adminSsoSecret string

@secure()
@description('Gedeeld geheim met de DTG Platform-MCP (marketing dashboard: SSO_HOMEBASE_SECRET), minstens 32 tekens.')
param platformSecret string

@description('Subnet voor VNet-integratie in het netwerk van het dataplatform (gedeeld met o.a. Marketing en Zipchat).')
param subnetId string = resourceId('Data-Platform-PRD-RG', 'Microsoft.Network/virtualNetworks/subnets', 'vnet-dtg-data-platform-prd', 'snet-app-integration')

@secure()
@description('Fine-grained GitHub-token dat alleen issues mag schrijven in githubFeedbackRepo (feedbackknop). Leeg = knop meldt dat feedback nog niet aanstaat.')
param githubFeedbackToken string = ''

@description('Mail als feedback is opgelost: app-registratie in Entra met Mail.Send (dezelfde als het dataplatform-dashboard). Leeg = geen mail.')
param mailGraphTenantId string = ''
param mailGraphClientId string = ''
@secure()
param mailGraphClientSecret string = ''

@description('Afzender van de mail als feedback is opgelost.')
param mailFrom string = 'automation@dutchtoysgroup.com'

@description('Repo waar feedback als issue in komt.')
param githubFeedbackRepo string = 'Dutchtoysgroup/homebase'

@description('Beheerders als komma-gescheiden e-mailadressen (alleen als er geen groep is).')
param adminEmails string = ''

@description('App Service-plan. B1 is genoeg voor een handvol tot enkele tientallen gebruikers.')
param appServiceSku string = 'B1'

@description('Rol Storage Blob Data Contributor voor de app toekennen. Vereist Owner of RBAC-beheerder op EXITNotion-RG; met alleen Contributor op false zetten en de rol apart laten toekennen (docs/azure-setup.md).')
param assignStorageRole bool = true

@description('Storage-account voor uploads (3-24 tekens, kleine letters en cijfers).')
param storageName string = 'dtghomebaseweu'

@description('E-mailadres dat een mail krijgt als Homebase onbereikbaar is of veel fouten geeft (R2). Leeg = wel meten, geen mails.')
param alertEmail string = ''

// Monitoring (R2): logs en Application Insights. De app meet zichzelf via de agent van App Service (geen code nodig).
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${appName}-logs'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${appName}-ai'
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logs.id
    IngestionMode: 'LogAnalytics'
  }
}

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
    virtualNetworkSubnetId: subnetId
    vnetRouteAllEnabled: true
    siteConfig: {
      linuxFxVersion: 'NODE|22-lts'
      appCommandLine: 'bash startup.sh'
      alwaysOn: true
      webSocketsEnabled: true
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      // Server én database (src/app/api/health); App Service vervangt een instantie die hier blijft falen.
      healthCheckPath: '/api/health'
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
        { name: 'ADMIN_SSO_URL', value: adminSsoUrl }
        { name: 'ADMIN_SSO_SECRET', value: adminSsoSecret }
        { name: 'PLATFORM_SECRET', value: platformSecret }
        { name: 'ADMIN_EMAILS', value: adminEmails }
        { name: 'GITHUB_FEEDBACK_TOKEN', value: githubFeedbackToken }
        { name: 'GITHUB_FEEDBACK_REPO', value: githubFeedbackRepo }
        { name: 'MAIL_GRAPH_TENANT_ID', value: mailGraphTenantId }
        { name: 'MAIL_GRAPH_CLIENT_ID', value: mailGraphClientId }
        { name: 'MAIL_GRAPH_CLIENT_SECRET', value: mailGraphClientSecret }
        { name: 'MAIL_FROM', value: mailFrom }
        { name: 'MAIL_FROM_NAME', value: 'Homebase' }
        { name: 'AZURE_STORAGE_ACCOUNT', value: storage.name }
        { name: 'AZURE_STORAGE_CONTAINER', value: uploads.name }
        { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString }
        { name: 'ApplicationInsightsAgent_EXTENSION_VERSION', value: '~3' }
        // AUTH_DEV_LOGIN staat hier bewust NIET: de testlogin werkt nooit op Azure.
      ]
    }
  }
}

// Uitrollen met een publish-profile uit GitHub Actions (zoals het platformdashboard); FTP blijft dicht.
resource scmPublishing 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2023-12-01' = {
  parent: app
  name: 'scm'
  properties: { allow: true }
}

resource ftpPublishing 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2023-12-01' = {
  parent: app
  name: 'ftp'
  properties: { allow: false }
}

// De app mag in de uploads-container lezen en schrijven met zijn eigen identiteit (geen sleutels in de configuratie).
resource blobContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (assignStorageRole) {
  name: guid(storage.id, app.id, 'blob-contributor')
  scope: storage
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
    principalId: app.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

// Beschikbaarheid van buitenaf: elke 5 minuten vanaf drie plekken in Europa /api/health opvragen.
resource availability 'Microsoft.Insights/webtests@2022-06-15' = {
  name: '${appName}-bereikbaar'
  location: location
  tags: { 'hidden-link:${insights.id}': 'Resource' }
  kind: 'standard'
  properties: {
    SyntheticMonitorId: '${appName}-bereikbaar'
    Name: 'Homebase bereikbaar'
    Enabled: true
    Frequency: 300
    Timeout: 30
    Kind: 'standard'
    RetryEnabled: true
    Locations: [
      { Id: 'emea-nl-ams-azr' }
      { Id: 'emea-gb-db3-azr' }
      { Id: 'emea-fr-pra-edge' }
    ]
    Request: {
      RequestUrl: '${appUrl}/api/health'
      HttpVerb: 'GET'
      ParseDependentRequests: false
    }
    ValidationRules: {
      ExpectedHttpStatusCode: 200
      SSLCheck: true
      SSLCertRemainingLifetimeCheck: 14
    }
  }
}

resource alertGroup 'Microsoft.Insights/actionGroups@2023-01-01' = if (!empty(alertEmail)) {
  name: '${appName}-meldingen'
  location: 'global'
  properties: {
    groupShortName: 'homebase'
    enabled: true
    emailReceivers: [{ name: 'beheer', emailAddress: alertEmail, useCommonAlertSchema: true }]
  }
}

// Mail als Homebase vanaf minstens twee plekken niet bereikbaar is (of de database niet antwoordt).
resource downAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (!empty(alertEmail)) {
  name: '${appName}-onbereikbaar'
  location: 'global'
  properties: {
    description: 'Homebase is niet bereikbaar, of de database antwoordt niet (/api/health).'
    severity: 1
    enabled: true
    scopes: [availability.id, insights.id]
    evaluationFrequency: 'PT1M'
    windowSize: 'PT5M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.WebtestLocationAvailabilityCriteria'
      webTestId: availability.id
      componentId: insights.id
      failedLocationCount: 2
    }
    actions: [{ actionGroupId: alertGroup.id }]
  }
}

// Mail bij veel serverfouten: meer dan 10 in 5 minuten.
resource errorAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (!empty(alertEmail)) {
  name: '${appName}-serverfouten'
  location: 'global'
  properties: {
    description: 'Meer dan 10 serverfouten (5xx) in 5 minuten.'
    severity: 2
    enabled: true
    scopes: [app.id]
    evaluationFrequency: 'PT1M'
    windowSize: 'PT5M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'Http5xx'
          metricName: 'Http5xx'
          metricNamespace: 'Microsoft.Web/sites'
          operator: 'GreaterThan'
          threshold: 10
          timeAggregation: 'Total'
          criterionType: 'StaticThresholdCriterion'
        }
      ]
    }
    actions: [{ actionGroupId: alertGroup.id }]
  }
}

output appName string = app.name
output appUrl string = appUrl
output principalId string = app.identity.principalId
output defaultHostName string = app.properties.defaultHostName
output customDomainVerificationId string = app.properties.customDomainVerificationId
output storageAccount string = storage.name
output insightsName string = insights.name
